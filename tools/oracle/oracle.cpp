// Kolf physics oracle.
//
// Links against the original (KDE 3.5 / Trinity) libkolf and drives KolfGame
// deterministically: the game's QTimers are stopped and fastTimeout() is
// stepped by hand, exactly like the JavaScript port's virtual clock does in
// tests/oracle-compare.mjs. Prints ball positions after every physics tick.
//
// usage: oracle <course> <hole> <players> <shot>... where shot = pre:angle:strength:ticks
//   pre      fast ticks to wait before putting (lets windmills/floaters move)
//   angle    putter angle in radians (KolfGame::putter->setAngle)
//   strength raw strength before KolfGame::shotStart()'s /8
//   ticks    fast ticks to simulate after the shot

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <tqtimer.h>
#include <tqcolor.h>
#include <tdeapplication.h>
#include <tdeaboutdata.h>
#include <tdecmdlineargs.h>

#define private public
#define protected public
#include "game.h"
#include "ball.h"
#include "slope.h"
#include "floater.h"
#undef private
#undef protected

static void stopTimers(KolfGame *g)
{
	g->timer->stop();
	g->fastTimer->stop();
	g->putterTimer->stop();
	g->autoSaveTimer->stop();
}

static void runCase(TDEApplication &app, ObjectList *obj, int argc, char **argv)
{
	const int hole = atoi(argv[1]);
	const int nplayers = atoi(argv[2]);
	PlayerList players;
	for (int i = 1; i <= nplayers; ++i) {
		players.append(Player());
		players.last().ball()->setColor(TQt::yellow);
		players.last().setName(TQString("P%1").arg(i));
		players.last().setId(i);
		// start mid-course with a clean score sheet (lastScore() of an empty
		// list is undefined behaviour in the original)
		TQValueList<int> sc;
		for (int h = 1; h < hole; ++h) sc.append(0);
		players.last().setScores(sc);
	}

	KolfGame *game = new KolfGame(obj, &players, TQString(argv[0]), 0);
	game->setSound(false);
	game->setUseMouse(false);
	game->startFirstHole(hole);
	stopTimers(game);
	app.processEvents();
	stopTimers(game);

	long tick = 0;
	for (int s = 3; s < argc; ++s) {
		int pre = 0, ticks = 0;
		double angle = 0, strength = 0;
		if (sscanf(argv[s], "%d:%lf:%lf:%d", &pre, &angle, &strength, &ticks) != 4)
			continue;
		for (int i = 0; i < pre; ++i) {
			game->fastTimeout();
			tick++;
		}
		game->putter->setAngle(angle);
		game->strength = strength;
		game->shotStart();
		printf("shot %d player %d\n", s - 2, (*game->curPlayer).id());
		for (int i = 0; i < ticks; ++i) {
			game->fastTimeout();
			tick++;
			if (tick % 27 == 0)
				game->timeout();
			stopTimers(game);
			app.processEvents();
			stopTimers(game);
			printf("t %ld", tick);
			for (PlayerList::Iterator it = players.begin(); it != players.end(); ++it) {
				Ball *b = (*it).ball();
				printf(" %.17g %.17g %d %d", b->x(), b->y(), (int)b->curState(), b->isVisible() ? 1 : 0);
			}
			printf("\n");
			if (!game->inPlay && i > 2)
				break;
		}
	}
	game->pause();
	stopTimers(game);
	game->hide();
	// leak on purpose: KolfGame's destructor isn't safe here and we exit soon
	new PlayerList(players);
}

// stdin: one case per line: <course> <hole> <players> <shot>...
int main(int argc, char **argv)
{
	srand(12345);
	TDEAboutData about("kolforacle", "kolforacle", "1");
	int fakeArgc = 1;
	TDECmdLineArgs::init(fakeArgc, argv, &about);
	TDEApplication app;

	ObjectList *obj = new ObjectList;
	obj->append(new SlopeObj());
	obj->append(new PuddleObj());
	obj->append(new WallObj());
	obj->append(new CupObj());
	obj->append(new SandObj());
	obj->append(new WindmillObj());
	obj->append(new BlackHoleObj());
	obj->append(new FloaterObj());
	obj->append(new BridgeObj());
	obj->append(new SignObj());
	obj->append(new BumperObj());

	char line[8192];
	int n = 0;
	while (fgets(line, sizeof line, stdin)) {
		char *args[64];
		int c = 0;
		for (char *tok = strtok(line, " \t\r\n"); tok && c < 64; tok = strtok(0, " \t\r\n"))
			args[c++] = tok;
		if (c < 3)
			continue;
		printf("#case %d\n", n++);
		runCase(app, obj, c, args);
		fflush(stdout);
	}
	printf("#done\n");
	fflush(stdout);
	_exit(0);
}
