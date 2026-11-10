// Prints TQRegion rects for polygons and TQPointArray::makeArc points.
// stdin lines:  P <winding 0|1> x y x y ...     -> region rects
//               A x y w h                        -> makeArc(x,y,w,h,0,5760) points
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include <tqapplication.h>
#include <tqregion.h>
#include <tqpointarray.h>
#include <tqmemarray.h>
int main(int argc, char **argv) {
	TQApplication app(argc, argv);
	char line[65536];
	while (fgets(line, sizeof line, stdin)) {
		char *tok = strtok(line, " \n");
		if (!tok) continue;
		if (tok[0] == 'P') {
			int wind = atoi(strtok(0, " \n"));
			TQMemArray<int> v; int n = 0; char *t;
			while ((t = strtok(0, " \n"))) { v.resize(n + 1); v[n++] = atoi(t); }
			TQPointArray pa(n / 2);
			for (int i = 0; i < n / 2; i++) pa.setPoint(i, v[2 * i], v[2 * i + 1]);
			TQRegion r(pa, wind);
			TQMemArray<TQRect> rs = r.rects();
			printf("R");
			for (unsigned i = 0; i < rs.size(); i++) printf(" %d %d %d %d", rs[i].x(), rs[i].y(), rs[i].width(), rs[i].height());
			printf("\n");
		} else if (tok[0] == 'A') {
			int x = atoi(strtok(0, " \n")), y = atoi(strtok(0, " \n")), w = atoi(strtok(0, " \n")), h = atoi(strtok(0, " \n"));
			TQPointArray pa; pa.makeArc(x, y, w, h, 0, 360 * 16);
			printf("A");
			for (unsigned i = 0; i < pa.size(); i++) printf(" %d %d", pa.point(i).x(), pa.point(i).y());
			printf("\n");
		}
		fflush(stdout);
	}
	return 0;
}
