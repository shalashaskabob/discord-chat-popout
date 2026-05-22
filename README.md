# KTGCord

Pop out Discord text channels and DMs into separate windows.

## Install

1. Install [Node.js](https://nodejs.org/) (v16+)
2. Unzip this folder
3. Open a terminal in the folder and run:

```
npm run inject
```

4. Restart Discord (close fully from system tray)

## Uninstall

```
npm run uninject
```

Then restart Discord.

## How to Use

- Click the **↗** button in any channel or DM header to pop it out
- The popout loads the last 3 hours of messages with images and embeds
- Type in the popout and press **Enter** to send messages
- New messages and deletions sync automatically
- Click any image to open it full size

## Note

This modifies the Discord client, which is against Discord's Terms of Service. Use at your own risk. Discord updates may require re-running `npm run inject`.
