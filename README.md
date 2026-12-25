# Kolf Revival

Kolf 1.1.1, the miniature golf game from KDE 3.5 (kdegames, 2002–2006), running in a browser.

This is a line-by-line port of the KDE 3.5 sources (`reference/kolf-kde3.5`, from the
`KDE/3.5` branch of invent.kde.org/games/kolf), from before the 2006 Qt 4 rewrite. The
courses, graphics, sounds and physics are the originals. The window looks like KDE 3.5:
Plastik style and Crystal icons.

## Run it

```sh
npm install          # dev tools only (esbuild, playwright-core)
npm run dev          # http://localhost:8642/
npm run build        # dist/kolf.html — one self-contained page (also the claude.ai Artifact)
npm test             # headless smoke test: every hole of every bundled course
npm run test:physics # solid walls and round balls vs Kolf's physics (a few minutes)
```

Add `?mockdb` to the URL (`?mockdb&uid=u_alice`) to try course sharing and global
high scores locally, using a localStorage-backed stand-in for the shared database.

## How it's built

| Layer | Files | What it reproduces |
|---|---|---|
| Qt 3 canvas | `src/engine/qcanvas.js`, `geometry.js` | QCanvas items, z-sorting with pointer tie-breaks, 16 px chunks, collisions tested at the item's *next* position, `QRegion(QPointArray)` scan conversion (Qt's copy of Xlib PolyReg.c, including its off-by-one merge quirk), `QPointArray::makeArc` |
| Painting | `src/engine/raster.js` | X11-style aliased fills, flat-capped wide lines, tiled pixmap brushes |
| kdelibs | `src/engine/kimageeffect.js`, `qcolor.js`, `kconfig.js` | `KImageEffect::gradient/blend/intensity` for slopes, `QColor::light/dark`, KConfig course files |
| Timers | `src/engine/timers.js` | QTimer on a virtual clock: 11 ms physics ticks, canvas advance every other tick, 300 ms shot check, 20 ms then 2 ms putter |
| Kolf | `src/kolf/*.js` | `game.cpp`, `ball.cpp`, `slope.cpp`, `floater.cpp`, the poolball plugin |
| App | `src/app/*.js` | `kolf.cpp` main window, New Game dialog, editor and config panels, scoreboard, saved games, high scores, sharing |

## kolf.golf

The standalone site runs on Cloudflare: one Worker (`worker/index.js`, config in
`wrangler.toml`) serves the game from `dist-site/` and provides what claude.ai provides the
Artifact version. A **Store** Durable Object is the shared database (shared courses, high
scores, online games) with live subscriptions; one **Room** Durable Object per online game
carries presence and the streamed shots. `src/app/site.js` gives the game the same `db` and
`room` shapes it uses on claude.ai, so the same build runs in both places. Players are
anonymous: each browser keeps a random token, and the Worker turns it into a public id.

```sh
npm run site:dev                      # the real Worker locally, http://127.0.0.1:8787
SITE=1 node tests/browser/online.mjs  # a full online game against it (?as=<name> per tab)
node tests/browser/site.mjs           # share a course, play it, global high scores
npm run site:deploy                   # build and deploy to kolf.golf
```

Set `ADMIN_UIDS` in `wrangler.toml` to player ids allowed to moderate (write anywhere).
Online games untouched for a week are deleted automatically.

## katz-brown.com

Jason Katz-Brown's personal site is this same Kolf, served by the same Worker: on
katz-brown.com it opens on his own course (`personal/`), a one-player game already going,
and the toolbar has one thing Kolf never had, a **Jason’s résumé** link. Two things go easier on
newcomers: the first hole plays silent (its cascade all at once is a lot), and a ball in the water
is dropped out of it for you, with no dialog, the status bar offering **Rehit from where you
putted** or **Drop again now** (to time a drop onto a passing floater) until the next shot.
Kolf's intro, behind New Game, carries one sign there, in walls clear of the intro's ball,
saying how to get in touch (`personal/contact.mjs`), and the page's icon is JKB in Kolf's walls
on grass, its corners rounded (`personal/favicon.mjs`), not Kolf's. Everything else, New Game, the editor, online play with kolf.golf's players (who are asked about
the water as Kolf always asked), is Kolf as usual.

The course is seven holes, a part of his life each, most recent first but for Alaska, the hardest, saved for last, and not a word of
text: everything is drawn with Kolf's own pieces. Hole 1 spells **JKB**: you tee off on a
steep chute, the ball runs down by itself and breaks a rack of 21 pool balls, and they
cascade past a shuttlecock to a funnel and on into a channel shaped like a J, which they
fill to make the J; at its tip a black hole fires balls back up over the shuttlecock's
feathers for a while before the J settles. Your ball rolls on down and comes to rest as the
third star of the Big Dipper's handle, the Dipper and North Star placed as on the Alaska flag
in gold sand; the K is drawn in water and the B in dabs of it, and a big raft sails back and
forth along the bank shot off the right wall, over the dab of the B in its way, to a
kicker that turns it into the tunnel under the J, down a slope and on to the cup (below "Persist!" in
Elizabeth Warren's handwriting, traced from my tattoo of it): a hole in one, if you time it with the raft. Then a 400 m speed skating oval to the ISU's dimensions laid corner to corner with no walls but its
own, rows of sand blocks marking its curves, with an inline speed skate (its frame through its three wheels' axles, its boot cut high) and a long-track clap skate (its boot low and sleek);
VOTE as an Election Day pinball table with curved corners and nothing outside them: bumpers in the middle, an orbit lane round the
top with the ballot box hanging under it, a skill shot up the plunger lane, and a voting
booth with a windmill over its door in the roof, whose black hole sends you round the orbit (and a
ball that comes round past the slot drops back down into the booth); the Data for Progress logo's four bars over
DFP, with MIT's bars, Google's G in four colors (with a black hole at its heart, reached only by a bank off the wall,
that drops you out of the top wall onto the cup: I'm Feeling Lucky) and
Airbnb's Bélo, on a slope that carries a putt round it toward the cup; a Scrabble board with
its premium squares in their real places (sand for word premiums, water for letter
premiums), QUACKLE played as an opening move (through the star, its Q on a double letter)
and WAYBILLS crossing it, a few tiles askew, the cup on the triple word square at the
top; a badminton court with no border but its own walls, two windmills facing each
other across the net, their arms sweeping it at different speeds, the shuttlecock in the way and a racket tilted on
each side; and last, Alaska, the coast and all 81 islands from the Census Bureau's map, every one
of the Aleutians included, the Brooks Range and the Alaska Range as mounds, Canada beyond the
border up to its Arctic coast, and the sea all round in water, out past the edges: tee off at
Dutch Harbor, take the boardwalk down to the terminal, where a hollow holds your ball for the
Alaska Marine Highway ferry across the Gulf, and putt off it up the long boardwalk to the State
Capitol, built out over the water with its top right corner on Juneau, and in through its front
door, with the cup inside. `personal/course.mjs`
(which `npm run build` runs, and which refuses any sign with text) writes it to
`personal/katz-brown.kolf`; `personal/make-alaska.mjs` made `personal/alaska.json` from
the Census map. The build puts the page at `dist-site/katz-brown/index.html`.

```sh
npx wrangler dev --var PERSONAL_PREVIEW:1   # then http://127.0.0.1:8787/?personal
node tests/browser/personal.mjs              # it opens on the course, with the Résumé link
node tests/browser/splash.mjs                # the water drops you out, and offers a rehit
node tests/browser/highscores.mjs            # a visitor's first round makes the list, under a name
```

## Verified against the original

`tools/oracle` builds the original C++ Kolf (the Trinity Desktop build of the same KDE 3.5
code, identical game logic) in Docker, and drives it headless and tick by tick.
`tests/oracle-compare.mjs` fires the same random shots through both engines and compares
every ball position on every tick:

```sh
docker build -t kolf-oracle-base -f tools/oracle/Dockerfile tools/oracle
docker build -t kolf-oracle -f tools/oracle/Dockerfile.oracle tools/oracle
node tests/oracle-compare.mjs 40 7
node tests/region-compare.mjs      # QRegion / makeArc pixel-for-pixel vs TQt
```

In the latest run, 33 of 40 random shots tracked the original within a millionth of a pixel on every tick, and 4 more ended within 2 px.
Two kinds of residual difference are inherent rather than porting bugs:

- **Equal-z ties** (the 3 remaining cases, all exact when re-run on their own). When the ball touches two overlapping objects of equal z (for example
  two walls meeting at a corner), Qt orders them by heap address. That order depended on
  malloc and on what was freed on earlier holes. This port uses creation order, which
  matches a fresh process.
- **Trig rounding.** glibc's and V8's trig functions occasionally differ in the last bit,
  which can flip an integer truncation many ticks later.

## Differences from the original, on purpose

- Saving a built-in or shared course makes a copy in your own library ("Save Course As").
  The original tried to write to the system install directory.
- "Create New" starts with a cup on hole 1 and edit mode on.
- "Player X will start off" is no longer announced after the last hole.
- Sharing is new: Game → Share Course Online publishes a saved course to everyone using the
  same Kolf link. They find it under **Shared Online** in the New Game dialog, and global
  high scores sit beside the local ones. Game → Export/Import Course File
  works with ordinary `.kolf` files.
- Game → Print keeps the original page layout (the hole at 72 dpi, centred, with the
  "Draw title text" option) and adds an editable title and paper size. Inside the claude.ai
  viewer, which blocks the browser's print dialog, it saves the page as a PDF to print.
- Sounds follow the physics. Kolf computed a wall-bounce volume from ball speed in 2002, but
  the `KVolumeControl` call that would have applied it was commented out, so every sound
  played at full volume. Here putts and bounces are as loud as they are hard (and duller
  when soft), every sound is panned to where it happens on the course, the black hole's hum
  travels toward its exit, and three silent impacts get sounds made from the original
  samples: balls clicking together, bumpers kicking, and a too-fast ball rattling over the
  cup's rim.
- **Replay Shot** (Hole menu) plays the last shot again. It was in Kolf's menus but commented
  out in `kolf.cpp` since 2002. Shots are recorded frame by frame (`src/kolf/netstate.js`) and
  played back with physics paused, then everything is put back exactly.
- **Play Online**: up to six people, each on their own Kolf, play one game. See below. New
  Game and Play Online are one dialog, all on one page (Kolf's had Players, Course and
  Options pages): choose *On This Computer* (the original) or *Online*, then the course on
  the left and the players on the right, the same either way. Online, you're one player:
  host a game on the chosen course, or join one with its invite code, or from the open
  games listed above.
- **Invite codes**: every online game gets a five-letter code (KXQMP: letters only, no I or
  O) and a link, `kolf.golf/KXQMP`, shown big in the waiting room with Copy Link (and Share
  on phones). The link opens Kolf straight on that game, ready to join once you've said who
  you are. On claude.ai the link is the artifact's with `#KXQMP`.
- **Fit to Window** (Settings → Zoom, the default) makes the course as big as the browser
  window allows around the menus, toolbar, scoreboard and status bar. The course is drawn a
  whole number of times over and then smoothed down to that size, so every one of its
  pixels comes out the same size on screen. The window keeps its size while you play: a long
  status or title is cut short rather than widening it, and there's room from the start for
  every hole's column on the scoreboard (`node tests/browser/steady.mjs` checks it).
- **The mouse outside the window**: on the desktop round Kolf's window, the mouse aims and
  putts as it does over the course (a click there that only closes an open menu doesn't
  putt). `node tests/browser/outside.mjs` checks it.
- **Signs** keep their sizes and walls, but their words sit up to 5 pixels lower than Qt 3 set
  them (right against the top wall), as far as the sign has room below them, and run down to
  the bottom wall rather than stopping short of it.
- **Flush corners**: a bridge's, sign's or floater's side walls stop at its bottom wall in
  every game (Kolf ran them a pixel past it), the intro included.
- Brief notes ("Course saved.") show for a few seconds in Kolf's status bar, as KDE apps did,
  never outside the window.
- **High scores without strict mode**: Kolf kept scores only for games started in strict mode.
  Now any round counts in which nobody did what strict mode forbids (undo, reset, switching or
  adding holes, editing; `game.strictBroken`), but for the tutorial, and a saved game remembers
  whether it still does. Before a score goes on the global list, a player who is only
  "Player 1" or "Guest" is asked what name to put it under, or may keep it off; the name is
  remembered. The lists pick out the round just played, or say it isn't on them,
  and open on everyone's when someone from this computer is on it
  (`tests/browser/highscores.mjs`).
- **Whose turn**: when the turn passes, the ball that's up sends out two ripples in its color
  and a tag names the player ("Alice's turn", "Bob tees off", online "Your turn!"). When the
  shot is yours to play (every turn on a shared computer; online, yours, every time), the
  course also dims for a moment as a spotlight closes in on your ball; watching someone else
  online, nothing dims. It takes about a second, never blocks a click, and fades the moment
  you click, press a key or move the mouse to aim (`src/app/turncue.js`). It replaces the
  "Player X will start off" box. Online, your turn also plays a soft two-note chime, buzzes a phone, and
  marks the tab title if you're looking elsewhere.
- **Touch screens**: a finger on the course only aims (tap, or drag). A Putt button under the
  course works like the space bar: hold and let go, or in advanced putting tap to start, tap
  for strength, tap for accuracy; ◀ ▶ buttons nudge the aim half a degree
  (`src/app/puttbar.js`, `tests/browser/mobile.mjs`).
- Reaching a hole's stroke limit is announced once, for that player. Kolf re-announced every
  player already out of the hole after every later shot, and also said "sorry" to someone who
  holed out on their last stroke.
- The last ball into the cup lies on top. Kolf stacked balls in the cup by score.
- **Solid walls and round balls** (`game.newPhysics`, on in the app; the engine defaults to
  Kolf's physics, which the oracle comparison above checks). Kolf bounced a ball off a wall by
  mirroring its direction whenever the two overlapped in a frame, never moved it back out,
  and then ignored that wall for a few frames; in corners and windmills a ball could meet the
  next wall during that pause, or overlap two at once, and skip through or ride on top. Now
  each frame's path is swept against every wall as a solid segment with round ends: the ball
  stops where it first touches, bounces off the true surface (a wall end's own round normal at
  a corner), keeping the speed along the wall and 1/1.2 of the speed into it, and goes on for
  the rest of the frame. A moving wall (windmill guard, floater) bounces the ball as something
  much heavier would: off its surface with the wall's own motion added (a resting ball struck
  by a windmill's guard leaves at 1 + 1/1.2 times the guard's speed). It counts the wall's
  real speed: walls move on Kolf's canvas advance, every other 11 ms tick, while balls move
  every tick. It never shoves a ball through a fixed wall: a floater or guard that would
  crush a ball against one turns back instead, as at the end of its track (Hard #14's floater
  closes on the border wall), and the ball stays put. But a floater whose deck passes over
  that wall slides under the ball instead, as in Kolf, and carries it over.
  A floater's deck rides above the course: a ball on it is carried (or rolls) over the walls
  below, and bounces off the floater's own walls as off still ones. Kolf drew a box's bottom
  wall a pixel above where its side walls end (bridges, floaters, signs), leaving two stubs
  below the box that turned a glancing shot; with solid walls the corners are flush.
  Balls meet as discs at the instant they touch and trade momentum along the line between
  their centres (restitution 0.9): the struck ball leaves along that line and the two part at
  nearly a right angle, as billiard balls do. Kolf moved the striking ball back along its own
  path and used rounded positions, so a half-ball hit sent the struck ball off at -18° instead
  of +30°, and thin hits didn't connect at all. `tests/physics.mjs` plays about 950 random shots
  over every hole of every built-in course and checks every frame: Kolf's physics leaves a ball
  inside a wall in 500 to 800 frames and lets it through about 90 times; the new physics, none.
- **The ball's centre decides where it is.** A ball goes into water, slows in sand, or is on
  a bridge, sign, windmill or floater only when its centre is over it, as painted. Kolf took
  a ball into water or sand with its centre a pixel and a half outside, in the margin its
  collision outline adds round an ellipse, so a ball fell in with only its rim over the edge;
  and it put a ball on a bridge or floater (safe above any water, and carried along) as soon
  as its rim touched one. Now a ball can roll up to the water and stop half over the edge.
- The editor has **Undo Edit** and **Redo Edit** (Hole menu, the arrows above "Add object",
  Ctrl+Z and Ctrl+Shift+Z / Ctrl+Y while editing). Each step (a drag, an added or deleted
  object, Clear Hole, a change in the settings panel) leaves a snapshot of the hole, the
  text Save would write, and undo reloads it. A wall end dragged within 6 px of another wall
  end snaps onto it, and a corner where walls meet drags as one; Shift-drag pulls a single end
  away (`tests/browser/editor-undo.mjs`).
- Turn order follows golf: everyone tees off (lowest score on the last hole first, as Kolf
  already did), then whoever is farthest from the hole putts next. Kolf went round robin.
- A ball at rest that someone else's shot knocks into a hazard goes back where it was, with
  no penalty and no message; Kolf asked the shooter whether to drop or rehit it.
- Dropping a ball outside a hazard never puts it through a wall or off the course (it's a
  rehit instead), and a ball that was already still when the water called it in backs away
  from the water rather than to the left. Kolf could leave such a ball where the water took
  it again, a stroke at a time, up to the hole's maximum. A rehit from a spot that's in the
  water now (it was on a floater that moved on) goes to the tee.
- Quit ends the game.

## Online play

The shooter's Kolf is the authority for each shot, and nobody else simulates it:

1. While the ball rolls, the shooter's Kolf streams the recorded frames (everything that moved,
   and the sounds) to the others over the claude.ai room, about five messages a second.
   Watchers play them about 0.3 s behind, so they see exactly what the shooter saw. Two Kolfs
   simulating independently could drift apart: Chrome and Safari round trig functions slightly
   differently, the same thing that limits the C++ comparison above.
2. When every ball has stopped (including a ball the next player tees up on a slope, which rolls
   off by itself, as it always did), the shooter writes the authoritative state to the match
   document: every ball's exact position and flags, the scores, whose turn it is, with a
   sequence number. Every Kolf adopts it, whatever it showed. Room messages can be dropped;
   the document can't. Watchers stay paused from the end of the stream until it arrives.
3. Only the Kolf whose turn it is takes input. If a player has been gone for 10 s, the first
   other player still there putts for them until they come back. Rejoining (Game → Play
   Online, or the prompt when Kolf reopens) loads the game exactly where it is.

Players are seats, not accounts: a seat is an account plus a device, so one person on a
phone and a laptop is two players. Two tabs in one browser share a seat (the most recently
opened one plays). If a device goes away, the same account on another device can take its
seat back. On kolf.golf, connections send a heartbeat every 15 s: phones drop connections
when they sleep, so the server forgets silent ones after 45 s, and a page that reconnects
replaces its own earlier connection (`tests/browser/ghost.mjs`).

When the last player leaves, the game ends for good: pressing Leave with nobody else there
ends it at once, and on kolf.golf a game's room that has been empty for five minutes ends it
(everyone just closed Kolf; a dozing phone comes back well within that). Ended games aren't
listed or offered for rejoining (`tests/browser/leave.mjs`, `SITE=1` for the server's half).

In the waiting room, earlier arrivals keep their ball colors, and a ball color that looks
like someone else's (CIEDE2000 colour difference under 20, `src/app/colors.js`) is changed
for the later arrival; click your own ball there to pick another. Joining picks a default
color nobody in that game already has.

A watchdog mends a stalled game: if the turn is ever left with a ball that's out of the hole
while others still play, or the game clock is stopped on the Kolf whose turn it is, it's put
right within a few seconds (`tests/browser/stall.mjs`).

The shooter's aim (putter angle, backswing, the advanced-putting circle) travels in room
presence, so everyone watches the putter move; someone else's putter is drawn see-through in
their ball's color, so it never looks like yours to play. Online games use strict mode; each Kolf records
only its own player's high score.

`tests/browser/online.mjs` plays a whole game between two browser tabs through the local
stand-in (`?mockdb`, BroadcastChannel). After every shot it checks that both Kolfs agree
exactly. It also covers a player leaving and rejoining mid-game. `SAME=1` runs the same game as one
account on two devices.

## Credits

Kolf © 2002–2005 Jason Katz-Brown, with Niklas Knutsson (advanced putting), Rik Hemsley,
Ryan Cumming (vector class), Daniel Matza-Brown (wall bouncing), Timo A. Hummel (sounds),
Rob Renaud and Aaron Seigo. Courses by Jason Katz-Brown, Niklas Knutsson (Classic), Neil
Stevens (Really Easy) and Rob Kaper (USA Pro). Crystal SVG icons by Everaldo and the KDE
artists (LGPL). GNU General Public License v2 or later; the source is at
https://github.com/jasonkb/kolfrevival, linked from Help → About Kolf.
