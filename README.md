# The Rest Is History — personal episode app

A small web app for browsing *The Rest Is History* by series and tracking what you've listened to. It installs to the iPhone home screen and plays in the background with lock-screen controls.

## How it works

- `scripts/build_feed.py` downloads the public RSS feed (Megaphone) and writes `episodes.json`. It groups multi-part episodes into series using their titles, e.g. `725. The Death of Captain Cook: At World's End (Part 1)`.
- `.github/workflows/refresh.yml` runs every 6 hours, on each push, and on demand. It rebuilds `episodes.json`, commits the file if it changed, and deploys the site to GitHub Pages.
- The app (`index.html`, `app.js`, `style.css`) is plain JavaScript with no build step. Listening progress is saved in the phone's browser storage and is never uploaded anywhere.

## One-time setup

1. Create a **public** repo on GitHub (for example `trih`) and push these files to the `main` branch.
2. In the repo, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. Go to **Actions → Refresh episodes and deploy → Run workflow**. The first run takes about a minute.
4. Your site will be at `https://<your-username>.github.io/trih/`.
5. On your iPhone, open that URL in **Safari**, then tap **Share → Add to Home Screen**.

## Using it

- **Home**: Continue listening, the next unplayed part of each series you've started, and the newest releases.
- **Series**: All multi-part series, with search and filters for In progress, Not started and Finished.
- **Episodes**: Everything, including standalone episodes.
- **Player**: Skip back 15s or forward 30s, speed control, sleep timer, and Next part. When a part finishes, the next part starts automatically (you can turn this off in More).
- An episode counts as played when it ends, or when you get within 45 seconds of the end.
- **More → Export progress** saves a backup file. Use it before switching phones. On iOS, re-adding the app to the home screen can clear its storage.

## Fixing series grouping

The title heuristics handle almost everything. If a series is split or merged wrongly, edit `overrides.json`:

```json
{
  "series_by_episode_number": { "301": "The French Revolution", "302": "The French Revolution" },
  "never_group": ["12 Days"]
}
```

Push the change and the workflow rebuilds the data.

## Local development

```bash
python tests/test_build_feed.py          # parser tests (also run in CI)
python scripts/build_feed.py             # fetch the live feed -> episodes.json
python -m http.server 8000               # then open http://localhost:8000
```

Note that `python -m http.server` doesn't support seeking in audio. Seeking works fine on GitHub Pages.
