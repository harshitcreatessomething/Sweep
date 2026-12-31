FROM node:24-bookworm-slim
WORKDIR /srv/sweep
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --omit=dev && mkdir -p /var/lib/sweep && chown node:node /var/lib/sweep
COPY cloud-store.cjs remote.cjs sleep.cjs zone.cjs zone-marks.cjs map-store.cjs study.cjs map-engine.cjs recorder.cjs travel.cjs server.cjs sensors.cjs readings.cjs planner.cjs geometry.cjs map-feed.cjs model.cjs floor-book.cjs cleaning-history.cjs insights.cjs web-insights.js studio.cjs studio.html coverage.cjs lane-preview.cjs web-lanes.js web-zone.js web-cube.js web-log.js web-visit.js cube-log.cjs visit.cjs cube-settings.cjs cube-schedule.cjs start-result.js public-pages.cjs web-page.cjs web-demo.cjs web-demo-api.js web-demo-launch.html web-demo.html web-language.js web-login.html web-trail.html household.cjs hosted.cjs render-edge.cjs vault.cjs connection-doctor.js replay.cjs web-replay.html view3d.cjs web-view3d.html web-shortcuts.js web-push.cjs notice-rules.cjs notice-files.cjs notices.cjs notice-worker.js web-notices.html web-zone-edit.js zone-edit.cjs web-schedule.js ./
COPY ios/Sweep.swiftpm/SweepText.json ./ios/Sweep.swiftpm/SweepText.json
USER node
CMD ["node","hosted.cjs","--inspect-robot"]
