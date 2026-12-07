# Shed agent

Runs on a computer at the farm. Takes a photo from each shed camera every 5 minutes (more often
around feed times), checks it is usable, and sends it to the dairy app's **Shed** screen.

## Test with a phone (no cameras bought yet)

1. Android phone: install **IP Webcam** (Pavel Khlebovich) → *Start server*. Note the address
   it shows, e.g. `http://192.168.1.50:8080`. Phone and computer must be on the same Wi-Fi/LAN.
   Check `http://192.168.1.50:8080/shot.jpg` opens a photo in the computer's browser.
2. In the app: **Shed → Setup → Add device**, copy the token (shown once).
3. Double-click `run_agent.bat`. It creates `config.toml` and opens it: paste the token, set the
   phone address (`.../shot.jpg`), set `url` to the server, save.
4. `run_agent.bat --test` — takes one photo per camera into `test_frames/` and checks the token.
5. `run_agent.bat` — runs for ever (restarts itself if it stops).

No phone handy? Use the commented `webcam` camera in `config.toml` (this computer's own camera).

## Switching to the real camera

Change the `[[camera]]` entry to the camera's RTSP or snapshot URL (examples in
`config.example.toml`). Keep the same `key` to keep that camera's history in the app.

## Files

| Folder | What |
|---|---|
| `outbox/` | Photos waiting while the internet is down; sent automatically later |
| `dataset/` | Every photo, kept locally for labelling and training the AI models later |
| `logs/agent.log` | What the agent did |
