# Preview the Finds website on your own computer

> Want to click every button for real (place orders, approve pieces, ship orders) with test data? Use [LOCAL-PREVIEW.md](LOCAL-PREVIEW.md) instead.

This shows the redesigned website on your PC at **http://localhost:5173**, built exactly the way GitHub Pages builds the live site. It shows the real shops and pieces from Finds.

**Nothing you do in the preview changes the live website.** A safety switch built into the preview blocks every change to live data: placing orders, saving products or shops, uploads, new accounts, password emails. You can still browse, search, open every page, and sign in to look at the seller and admin dashboards. If you press a button that would change something, you'll see the message "Preview mode: changes to live data are switched off on this computer." An amber label in the corner reminds you that you're in preview mode. Neither the label nor the safety switch is ever published.

## One-time setup (Windows)

1. **Install Python** (free). Go to https://www.python.org/downloads/ and click the big yellow **Download Python** button. Run the installer, tick **"Add python.exe to PATH"** at the bottom of the first screen, then click **Install Now**.
2. **Download the website files.** On GitHub, open the repository, switch to the branch `claude/youthful-knuth-6pvuvc`, click the green **Code** button, then **Download ZIP**.
3. **Unzip it.** Right-click the downloaded ZIP file, choose **Extract All…**, then **Extract**.

## Start the preview

1. Open the extracted folder.
2. Double-click **`preview.bat`**.
3. A black window opens and your browser opens **http://localhost:5173** by itself after a moment. If it doesn't, type that address into your browser.

Keep the black window open while you look around. To stop the preview, close the black window (or click it and press **Ctrl + C**).

## If something goes wrong

| What you see | What to do |
|---|---|
| "'python' is not recognized" or the window closes at once | Python isn't installed, or "Add python.exe to PATH" wasn't ticked. Run the Python installer again, choose **Modify**, and make sure it's added to PATH. |
| "Port 5173 is busy" | A preview is already running. Close the other black window, or open a Command Prompt in the folder and run `py serve.py --port 5174`, then visit http://localhost:5174. |
| The page looks old after an update | Download the ZIP again, extract it, and start `preview.bat` from the new folder. |
| Windows asks whether to allow Python on the network | Choose **Private networks** only. The preview listens only on your own computer. |

## For developers

```bash
python serve.py               # build and serve on http://localhost:5173 with writes blocked
python serve.py --no-browser  # don't open a browser window
python serve.py --port 8080   # use another port
```

`serve.py` runs the build step from `.github/workflows/pages.yml` unchanged into `_site/`, so the preview is the same set of files that GitHub Pages publishes. The read-only guard is injected into the served `index.html` only. `python serve.py --allow-changes` turns the guard off and lets the preview change live data; don't use it unless you mean to.
