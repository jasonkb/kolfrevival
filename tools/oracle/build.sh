#!/bin/bash
set -e
mkdir -p /build && cp /src/tdekolf/* /build/ && cp /src/oracle.cpp /build/ && cd /build
for h in $(grep -l TQ_OBJECT *.h); do tmoc $h -o ${h%.h}.moc; done
# game.cpp etc. #include "foo.moc" at the bottom
CF="-O1 -I. -I/usr/include/tqt -I/opt/trinity/include $(pkg-config --cflags tqt-mt) -w"
OBJS=""
for f in game ball canvasitem config object slope floater vector kcomboboxdialog kvolumecontrol; do
  g++ $CF -c $f.cpp -o $f.o; OBJS="$OBJS $f.o"
done
g++ $CF -c oracle.cpp -o oracle.o
g++ -o /usr/local/bin/oracle oracle.o $OBJS -L/opt/trinity/lib -Wl,-rpath,/opt/trinity/lib \
  -ltdeprint -ltdeio -ltdeui -ltdefx -ltdecore -lDCOP -lartskde -lartsflow_idl -lartsflow -lkmedia2_idl -lsoundserver_idl -lqtmcop -lmcop $(pkg-config --libs tqt-mt)
echo built
