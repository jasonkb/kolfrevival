# Ground-truth oracle: the original Kolf physics (KDE 3.5 code, as maintained
# by the Trinity Desktop project) driven by a small harness under Xvfb.
FROM debian:bookworm
RUN echo "deb [trusted=yes] http://mirror.ppa.trinitydesktop.org/trinity/deb/trinity-r14.1.x bookworm main deps" > /etc/apt/sources.list.d/tde.list && \
    apt-get -o Acquire::AllowInsecureRepositories=true update -qq && \
    DEBIAN_FRONTEND=noninteractive apt-get install -y --allow-unauthenticated -qq \
      build-essential pkg-config xvfb xauth kolf-trinity kolf-trinity-dev tdelibs14-trinity-dev 2>&1 | tail -3 && \
    apt-get clean
