FROM node:24-bookworm-slim
WORKDIR /srv/sweep
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --omit=dev && mkdir -p /var/lib/sweep && chown node:node /var/lib/sweep
<<<<<<< HEAD
COPY cloud-store.cjs remote.cjs sleep.cjs zone.cjs zone-marks.cjs map-store.cjs study.cjs map-engine.cjs recorder.cjs travel.cjs server.cjs sensors.cjs readings.cjs planner.cjs geometry.cjs map-feed.cjs model.cjs floor-book.cjs cleaning-history.cjs insights.cjs web-insights.js studio.cjs studio.html coverage.cjs lane-preview.cjs web-lanes.js web-zone.js start-result.js public-pages.cjs web-page.cjs web-login.html web-trail.html hosted.cjs render-edge.cjs vault.cjs connection-doctor.js replay.cjs web-replay.html view3d.cjs web-view3d.html ./
=======
COPY cloud-store.cjs remote.cjs sleep.cjs zone.cjs map-store.cjs study.cjs map-engine.cjs recorder.cjs travel.cjs server.cjs sensors.cjs readings.cjs planner.cjs geometry.cjs map-feed.cjs model.cjs floor-book.cjs cleaning-history.cjs insights.cjs web-insights.js studio.cjs studio.html coverage.cjs lane-preview.cjs web-lanes.js web-zone.js web-shortcuts.js start-result.js public-pages.cjs web-page.cjs web-login.html web-trail.html hosted.cjs render-edge.cjs vault.cjs connection-doctor.js replay.cjs web-replay.html view3d.cjs web-view3d.html ./
>>>>>>> tmp-integrate
USER node
CMD ["node","hosted.cjs","--inspect-robot"]
