# Moving old data into the new app (S61.4)

Copies each user's LinkedIn posts, finished videos, waiting ideas and channel settings. Old data is never changed or
deleted. Nothing is sent or scheduled. Run it where the app runs (it reads MongoDB and the data folder).

1. Practice (writes nothing): `npm run cli -- migrate-app`
2. Back up: `mongodump --uri "$MONGODB_URI" --db shorts_agent --gzip --archive=before-migrate.gz`, and copy `backend/data`
   (settings are saved to the MongoDB profile; the data folder is only read).
3. Real run: `npm run cli -- migrate-app --yes`. Running it again adds nothing.

Go back: `mongorestore --uri "$MONGODB_URI" --drop --nsInclude 'shorts_agent.*' --gzip --archive=before-migrate.gz`.
`--drop` also loses anything users did after the backup, so restore only right away. A collection that did not exist at
backup time is not dropped: empty it by hand.
