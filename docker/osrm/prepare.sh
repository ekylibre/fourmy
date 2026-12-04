#!/bin/sh
# Prépare les données OSRM (profil tracteur) dans un volume Docker (`fourmy_osrm` par défaut,
# `OSRM_VOLUME` pour un autre).
# Usage : [OSRM_VOLUME=…] docker/osrm/prepare.sh [région Geofabrik…]
#   docker/osrm/prepare.sh                                        # europe/france/aquitaine
#   docker/osrm/prepare.sh europe/france/aquitaine europe/france/pays-de-la-loire
# Démo (demo.fourmy.org, ek-node02, en root) : volume externe de la stack, Nouvelle-Aquitaine entière
# (le GAEC JOULIN est en Charente-Maritime, dans l'extrait poitou-charentes) :
#   OSRM_VOLUME=fourmy_demo_osrm docker/osrm/prepare.sh \
#     europe/france/aquitaine europe/france/limousin europe/france/poitou-charentes
#   puis redémarrer le service `osrm` de la stack (≈ 6 Go de mémoire pendant la préparation).
# Plusieurs régions sont fusionnées (osmium merge) en un seul graphe : un seul
# service pour toutes les fermes (lot IT4, temps de travaux de l'assolement).
# Relancer pour mettre la carte à jour ; le service `osrm` relit les fichiers au démarrage.
# Adresses Geofabrik : <région>/<nom>/<nom>-latest.osm.pbf (l'ancienne forme <région>-latest
# redirige vers un chemin introuvable depuis novembre 2026).
set -eu
[ $# -eq 0 ] && set -- europe/france/aquitaine
HERE="$(cd "$(dirname "$0")" && pwd)"
IMAGE="${OSRM_IMAGE:-osrm/osrm-backend:v5.25.0}"
VOLUME="${OSRM_VOLUME:-fourmy_osrm}"
NAMES=""
for REGION in "$@"; do NAMES="${NAMES:+$NAMES }$(basename "$REGION")"; done
docker volume create "$VOLUME" >/dev/null
docker run --rm -v "$VOLUME":/data alpine:3.20 sh -c "cd /data && rm -f region-*.osm.pbf"
i=0
for REGION in "$@"; do
  i=$((i + 1))
  docker run --rm -v "$VOLUME":/data alpine:3.20 sh -c \
    "cd /data && wget -q -O region-$i.osm.pbf https://download.geofabrik.de/${REGION}/$(basename "$REGION")-latest.osm.pbf"
done
if [ "$i" -eq 1 ]; then
  docker run --rm -v "$VOLUME":/data alpine:3.20 sh -c "cd /data && mv region-1.osm.pbf map.osm.pbf"
else
  # Fusion des extraits (osmium-tool de Debian).
  docker run --rm -v "$VOLUME":/data debian:bookworm-slim sh -c \
    "apt-get update -qq && apt-get install -y -qq osmium-tool >/dev/null && cd /data && osmium merge region-*.osm.pbf -o map.osm.pbf --overwrite && rm -f region-*.osm.pbf"
fi
docker run --rm -v "$VOLUME":/data alpine:3.20 sh -c "echo '${NAMES}' > /data/region"
docker run --rm -v "$VOLUME":/data -v "$HERE/tractor.lua:/opt/tractor.lua:ro" "$IMAGE" \
  osrm-extract -p /opt/tractor.lua /data/map.osm.pbf
docker run --rm -v "$VOLUME":/data "$IMAGE" osrm-partition /data/map.osrm
docker run --rm -v "$VOLUME":/data "$IMAGE" osrm-customize /data/map.osrm
echo "OSRM prêt (${NAMES}, volume ${VOLUME}) : docker compose -f docker/compose.dev.yml up -d osrm, ou redémarrer le service osrm de la stack"
