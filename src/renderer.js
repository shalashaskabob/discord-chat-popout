/**
 * KTGCord - Renderer
 */

(function () {
  "use strict";

  if (window.KTGCord) return;

  // ── Bridge to main process ─────────────────────────────────────────

  function sendToMain(type, data) {
    console.log("__KTGCORD__:" + JSON.stringify({ type, data }));
    return true;
  }

  // ── Auth token capture ───────────────────────────────────────────────

  let authToken = null;
  const originalFetch = window.fetch;

  // Intercept fetch
  window.fetch = function (...args) {
    try {
      const opts = args[1];
      if (opts?.headers) {
        let auth = null;
        if (opts.headers instanceof Headers) {
          auth = opts.headers.get("Authorization");
        } else if (typeof opts.headers === "object") {
          auth = opts.headers.Authorization || opts.headers.authorization;
        }
        if (auth && !auth.startsWith("Bot ")) {
          authToken = auth;
        }
      }
    } catch (e) {}
    return originalFetch.apply(this, args);
  };

  // Also intercept XMLHttpRequest (Discord may use XHR)
  const origXHROpen = XMLHttpRequest.prototype.open;
  const origXHRSetHeader = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
    if (name.toLowerCase() === "authorization" && value && !value.startsWith("Bot ")) {
      authToken = value;
    }
    return origXHRSetHeader.call(this, name, value);
  };

  // ── Fetch messages from Discord API ────────────────────────────────

  async function waitForToken(maxWaitMs) {
    if (authToken) return true;
    const start = Date.now();
    while (!authToken && Date.now() - start < maxWaitMs) {
      await new Promise((r) => setTimeout(r, 200));
    }
    return !!authToken;
  }

  async function fetchMessages(channelId, hoursBack) {
    // Wait up to 5 seconds for Discord to make a request so we can capture the token
    const hasToken = await waitForToken(5000);

    if (!hasToken) {
      console.error("[KTGCord] No auth token captured after 5s.");
      return [];
    }

    console.log("[KTGCord] Auth token captured, fetching messages...");

    const cutoff = Date.now() - hoursBack * 60 * 60 * 1000;
    const allMessages = [];
    let beforeId = null;
    let done = false;

    while (!done) {
      let url = `/api/v9/channels/${channelId}/messages?limit=100`;
      if (beforeId) url += `&before=${beforeId}`;

      try {
        const res = await originalFetch(url, {
          headers: { Authorization: authToken },
        });

        if (!res.ok) {
          console.error("[KTGCord] API error:", res.status);
          break;
        }

        const msgs = await res.json();
        if (!msgs.length) break;

        for (const msg of msgs) {
          const msgTime = new Date(msg.timestamp).getTime();
          if (msgTime < cutoff) {
            done = true;
            break;
          }
          allMessages.push(msg);
        }

        beforeId = msgs[msgs.length - 1].id;

        if (msgs.length < 100) break;
      } catch (e) {
        console.error("[KTGCord] Fetch error:", e);
        break;
      }
    }

    // Reverse so oldest first
    allMessages.reverse();
    console.log(`[KTGCord] Fetched ${allMessages.length} messages from API.`);
    return allMessages;
  }

  // ── Theme from Discord CSS variables ───────────────────────────────

  // Convert any CSS color (oklab, color-mix, etc.) to plain rgb() via canvas
  const _colorCanvas = document.createElement("canvas");
  _colorCanvas.width = 1;
  _colorCanvas.height = 1;
  const _colorCtx = _colorCanvas.getContext("2d");

  function toRGB(cssColor) {
    _colorCtx.clearRect(0, 0, 1, 1);
    _colorCtx.fillStyle = "#000000"; // reset
    _colorCtx.fillStyle = cssColor;
    _colorCtx.fillRect(0, 0, 1, 1);
    const [r, g, b] = _colorCtx.getImageData(0, 0, 1, 1).data;
    return `rgb(${r}, ${g}, ${b})`;
  }

  function resolveColor(varName, fallback) {
    const el = document.createElement("div");
    el.style.backgroundColor = `var(${varName}, ${fallback})`;
    el.style.position = "absolute";
    el.style.visibility = "hidden";
    document.body.appendChild(el);
    const resolved = getComputedStyle(el).backgroundColor;
    el.remove();

    if (!resolved || resolved === "rgba(0, 0, 0, 0)") return fallback;
    if (resolved.startsWith("rgb(")) return resolved;

    // Convert oklab/color-mix/etc to plain rgb
    return toRGB(resolved);
  }

  function getActualColor(element, property) {
    const raw = getComputedStyle(element)[property];
    if (!raw || raw === "rgba(0, 0, 0, 0)") return null;
    if (raw.startsWith("rgb(")) return raw;
    return toRGB(raw);
  }

  function getThemeCSS() {
    // Read the ACTUAL rendered body background (Discord applies it there)
    const bodyBg = getActualColor(document.body, "backgroundColor") || "#313338";

    const theme = {
      bg: bodyBg,
      headerBg: getActualColor(document.body, "backgroundColor") || resolveColor("--background-secondary", "#2b2d31"),
      headerBorder: resolveColor("--background-tertiary", "#1e1f22"),
      text: resolveColor("--text-normal", "#dbdee1"),
      textBright: resolveColor("--header-primary", "#f2f3f5"),
      textMuted: resolveColor("--text-muted", "#80848e"),
      msgHover: resolveColor("--background-modifier-hover", "#2e3035"),
      inputBg: resolveColor("--channeltextarea-background", "#383a40"),
      inputPlaceholder: resolveColor("--text-muted", "#6d6f78"),
      scrollThumb: resolveColor("--scrollbar-thin-thumb", "#1a1b1e"),
      link: resolveColor("--text-link", "#00a8fc"),
    };
    console.log("[KTGCord] Resolved theme:", JSON.stringify(theme));
    return theme;
  }

  // ── Message HTML rendering ─────────────────────────────────────────

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  function renderApiMessage(msg) {
    const author = msg.author?.global_name || msg.author?.username || "Unknown";
    const isBot = msg.author?.bot;
    const avatar = msg.author?.avatar
      ? `https://cdn.discordapp.com/avatars/${msg.author.id}/${msg.author.avatar}.png?size=40`
      : `https://cdn.discordapp.com/embed/avatars/${(parseInt(msg.author?.id || "0") >> 22) % 6}.png`;
    const time = new Date(msg.timestamp).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    const content = escapeHtml(msg.content || "");

    const botBadge = isBot
      ? `<span class="msg-bot">APP</span>`
      : "";

    // Attachments (images, files)
    let attachmentsHtml = "";
    if (msg.attachments?.length) {
      attachmentsHtml = msg.attachments
        .map((a) => {
          if (a.content_type?.startsWith("image/") || /\.(png|jpg|jpeg|gif|webp)$/i.test(a.filename)) {
            return `<img src="${escapeHtml(a.url)}" class="msg-image" />`;
          }
          if (a.content_type?.startsWith("video/") || /\.(mp4|webm|mov)$/i.test(a.filename)) {
            return `<video src="${escapeHtml(a.url)}" class="msg-video" controls></video>`;
          }
          return `<a href="${escapeHtml(a.url)}" target="_blank" class="msg-attachment">📎 ${escapeHtml(a.filename)}</a>`;
        })
        .join("");
    }

    // Embeds (e.g., TradingView charts, link previews)
    let embedsHtml = "";
    if (msg.embeds?.length) {
      embedsHtml = msg.embeds
        .map((e) => {
          let inner = "";

          if (e.title) {
            const titleHtml = e.url
              ? `<a href="${escapeHtml(e.url)}" target="_blank" class="embed-title">${escapeHtml(e.title)}</a>`
              : `<div class="embed-title">${escapeHtml(e.title)}</div>`;
            inner += titleHtml;
          }
          if (e.description) {
            inner += `<div class="embed-desc">${escapeHtml(e.description)}</div>`;
          }
          if (e.image?.url || e.image?.proxy_url) {
            inner += `<img src="${escapeHtml(e.image.proxy_url || e.image.url)}" class="msg-image" />`;
          }
          if (e.thumbnail?.url || e.thumbnail?.proxy_url) {
            inner += `<img src="${escapeHtml(e.thumbnail.proxy_url || e.thumbnail.url)}" class="embed-thumb" />`;
          }

          if (!inner) return "";

          const color = e.color
            ? `border-left: 3px solid #${e.color.toString(16).padStart(6, "0")};`
            : "border-left: 3px solid #4f545c;";

          return `<div class="embed" style="${color}">${inner}</div>`;
        })
        .join("");
    }

    return `
      <div class="msg" data-msg-id="${msg.id}">
        <img class="msg-avatar" src="${avatar}" />
        <div class="msg-body">
          <div class="msg-header">
            <span class="msg-author">${escapeHtml(author)}</span>
            ${botBadge}
            <span class="msg-time">${time}</span>
          </div>
          ${content ? `<div class="msg-content">${content}</div>` : ""}
          ${attachmentsHtml}
          ${embedsHtml}
        </div>
      </div>
    `;
  }

  // ── Build popout HTML ──────────────────────────────────────────────

  function buildPopoutHTML(channelId, channelName, guildName, messagesHtml, isDM) {
    const t = getThemeCSS();
    const prefix = isDM ? "@" : "#";

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="ktgcord-channel" content="${channelId}">
  <title>${prefix}${escapeHtml(channelName)} - ${escapeHtml(guildName)}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      background: ${t.bg};
      color: ${t.text};
      font-family: "gg sans", "Noto Sans", "Helvetica Neue", Helvetica, Arial, sans-serif;
      font-size: 14px;
      display: flex;
      flex-direction: column;
      height: 100vh;
    }
    .header {
      background: ${t.headerBg};
      padding: 12px 16px;
      border-bottom: 1px solid ${t.headerBorder};
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }
    .header-hash { color: ${t.textMuted}; font-size: 20px; }
    .header-name { font-weight: 600; color: ${t.textBright}; }
    .messages {
      flex: 1;
      overflow-y: auto;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .messages::-webkit-scrollbar { width: 8px; }
    .messages::-webkit-scrollbar-track { background: transparent; }
    .messages::-webkit-scrollbar-thumb { background: ${t.scrollThumb}; border-radius: 4px; }
    .msg {
      display: flex;
      gap: 12px;
      padding: 4px 8px;
    }
    .msg:hover { background: ${t.msgHover}; border-radius: 4px; }
    .msg-avatar { width: 40px; height: 40px; border-radius: 50%; flex-shrink: 0; object-fit: cover; }
    .msg-body { flex: 1; min-width: 0; }
    .msg-header { display: flex; align-items: center; gap: 6px; }
    .msg-author { font-weight: 600; color: ${t.textBright}; }
    .msg-bot {
      background: #5865f2; color: #fff; font-size: 10px; font-weight: 600;
      padding: 1px 4px; border-radius: 3px; text-transform: uppercase;
    }
    .msg-time { font-size: 11px; color: ${t.textMuted}; }
    .msg-content { line-height: 1.375; word-wrap: break-word; white-space: pre-wrap; margin-top: 2px; }
    .msg-image { max-width: 400px; max-height: 300px; border-radius: 8px; margin-top: 8px; display: block; cursor: pointer; }
    .msg-video { max-width: 400px; max-height: 300px; border-radius: 8px; margin-top: 8px; }
    .msg-attachment {
      color: ${t.link}; text-decoration: none; display: inline-block; margin-top: 4px;
      padding: 8px 12px; background: ${t.headerBg}; border-radius: 8px;
      border: 1px solid ${t.headerBorder};
    }
    .msg-attachment:hover { text-decoration: underline; }
    .embed {
      padding: 8px 12px; margin-top: 8px; border-radius: 4px;
      background: ${t.headerBg}; max-width: 400px;
    }
    .embed-title { font-weight: 600; color: ${t.link}; text-decoration: none; }
    .embed-title:hover { text-decoration: underline; }
    .embed-desc { font-size: 13px; color: ${t.text}; margin-top: 4px; }
    .embed-thumb { max-width: 80px; max-height: 80px; border-radius: 4px; margin-top: 8px; }
    .input-area {
      background: ${t.inputBg};
      margin: 0 16px 16px;
      border-radius: 8px;
      padding: 8px 16px;
      flex-shrink: 0;
    }
    .input-area textarea {
      width: 100%;
      background: transparent;
      border: none;
      color: ${t.text};
      font-family: inherit;
      font-size: 14px;
      resize: none;
      outline: none;
      max-height: 120px;
    }
    .input-area textarea::placeholder { color: ${t.inputPlaceholder}; }
    .loading {
      display: flex; align-items: center; justify-content: center;
      padding: 20px; color: ${t.textMuted};
    }
  </style>
</head>
<body>
  <div class="header">
    <span class="header-hash">${prefix}</span>
    <span class="header-name">${escapeHtml(channelName)}</span>
  </div>
  <div class="messages" id="messages">${messagesHtml || '<div class="loading">Loading messages...</div>'}</div>
  <div class="input-area">
    <textarea id="input" rows="1" placeholder="Message ${prefix}${escapeHtml(channelName)}"></textarea>
  </div>
  <script>
    var m = document.getElementById("messages");
    m.scrollTop = m.scrollHeight;
    m.addEventListener("click", function(e) {
      if (e.target.tagName === "IMG" && e.target.classList.contains("msg-image")) {
        window.open(e.target.src, "_blank");
      }
    });
    // Send messages from popout
    var input = document.getElementById("input");
    var channelId = document.querySelector('meta[name="ktgcord-channel"]')?.content;
    input.addEventListener("keydown", function(e) {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        var content = input.value.trim();
        if (!content || !channelId) return;
        console.log("__KTGCORD_SEND__:" + JSON.stringify({ channelId: channelId, content: content }));
        input.value = "";
      }
    });
    input.addEventListener("input", function() {
      input.style.height = "auto";
      input.style.height = Math.min(input.scrollHeight, 120) + "px";
    });
  <\/script>
</body>
</html>`;
  }

  // ── Channel info from DOM ──────────────────────────────────────────

  function getChannelInfoFromDOM() {
    const isDM = window.location.pathname.includes("/channels/@me/");

    // Channel/DM name from the heading
    const headings = document.querySelectorAll("h1");
    let channelName = "";
    for (const h of headings) {
      const text = h.textContent?.trim();
      if (text && text.length < 60) {
        channelName = text;
        break;
      }
    }
    if (!channelName) channelName = isDM ? "DM" : "channel";

    let guildName;
    if (isDM) {
      guildName = "Direct Messages";
    } else {
      const guildHeader = document.querySelector('h2[class*="name_"]');
      guildName = guildHeader?.textContent?.trim() || "Server";
    }

    return { channelName, guildName, isDM };
  }

  // ── Popout logic ───────────────────────────────────────────────────

  const activePopouts = new Set();
  const popoutKnownIds = new Map(); // channelId -> Set of message IDs

  async function popoutChannel(channelId) {
    if (activePopouts.has(channelId)) return;

    const info = getChannelInfoFromDOM();

    // Open the popout immediately with a loading state
    const loadingHtml = buildPopoutHTML(channelId, info.channelName, info.guildName, "", info.isDM);
    activePopouts.add(channelId);

    sendToMain("popout", {
      channelId,
      channelName: info.channelName,
      guildName: info.guildName,
      html: loadingHtml,
    });

    // Fetch 3 hours of messages from the API
    const messages = await fetchMessages(channelId, 3);
    const messagesHtml = messages.map(renderApiMessage).join("");

    // Send the messages to the popout window
    sendToMain("popout-replace-messages", {
      channelId,
      html: messagesHtml,
    });

    // Track message IDs to avoid duplicates in live updates
    const knownIds = new Set(messages.map((m) => m.id));
    popoutKnownIds.set(channelId, knownIds);

    // Poll for new messages and deletions every 3 seconds
    const pollInterval = setInterval(async () => {
      if (!activePopouts.has(channelId)) {
        clearInterval(pollInterval);
        return;
      }

      try {
        // Fetch new messages
        const afterId = messages.length ? messages[messages.length - 1].id : null;
        let url = `/api/v9/channels/${channelId}/messages?limit=50`;
        if (afterId) url += `&after=${afterId}`;

        const res = await originalFetch(url, {
          headers: { Authorization: authToken },
        });
        if (!res.ok) return;

        const newMsgs = await res.json();
        newMsgs.reverse();

        for (const msg of newMsgs) {
          if (knownIds.has(msg.id)) continue;
          knownIds.add(msg.id);
          messages.push(msg);
          sendToMain("popout-message", {
            channelId,
            html: renderApiMessage(msg),
          });
        }
      } catch (e) {}

      // Check for deletions — re-fetch recent messages and compare
      try {
        const res = await originalFetch(
          `/api/v9/channels/${channelId}/messages?limit=100`,
          { headers: { Authorization: authToken } }
        );
        if (!res.ok) return;

        const currentMsgs = await res.json();
        const currentIds = new Set(currentMsgs.map((m) => m.id));

        // Find IDs we have that no longer exist on the server
        for (const id of knownIds) {
          if (!currentIds.has(id)) {
            knownIds.delete(id);
            sendToMain("popout-delete-message", { channelId, messageId: id });
          }
        }
      } catch (e) {}
    }, 3000);

    console.log("[KTGCord] Popout opened for #" + info.channelName);
  }

  // ── Expose API ─────────────────────────────────────────────────────

  window.KTGCord = {
    _onPopoutClosed(channelId) {
      activePopouts.delete(channelId);
    },
    async _sendMessage(channelId, content) {
      if (!authToken) {
        console.error("[KTGCord] No auth token for sending.");
        return;
      }
      try {
        const res = await originalFetch(`/api/v9/channels/${channelId}/messages`, {
          method: "POST",
          headers: {
            Authorization: authToken,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ content }),
        });
        if (!res.ok) {
          console.error("[KTGCord] Send failed:", res.status);
        } else {
          const msg = await res.json();
          // Add to known IDs so the poll doesn't duplicate it
          const knownIds = popoutKnownIds.get(channelId);
          if (knownIds) knownIds.add(msg.id);
          // Show it in the popout immediately
          sendToMain("popout-message", {
            channelId,
            html: renderApiMessage(msg),
          });
          console.log("[KTGCord] Message sent to", channelId);
        }
      } catch (e) {
        console.error("[KTGCord] Send error:", e);
      }
    },
  };

  // ── Inject popout button ───────────────────────────────────────────

  function injectPopoutButton() {
    const observer = new MutationObserver(() => {
      const toolbar = document.querySelector(
        '[class*="toolbar_"] [class*="iconWrapper_"]:first-child'
      )?.parentElement;

      if (!toolbar || toolbar.dataset.ktgcordInjected) return;
      toolbar.dataset.ktgcordInjected = "true";

      const btn = document.createElement("div");
      btn.className = toolbar.firstChild?.className || "";
      btn.style.cursor = "pointer";
      btn.title = "Pop Out Channel";
      btn.innerHTML = `
        <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" style="color: #b5bac1;">
          <path d="M19 19H5V5h7V3H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/>
        </svg>
      `;

      btn.addEventListener("click", () => {
        // Match both guild channels (/channels/123/456) and DMs (/channels/@me/456)
        const match = window.location.pathname.match(/\/channels\/(?:@me|\d+)\/(\d+)/);
        const channelId = match?.[1];
        console.log("[KTGCord] Popout clicked, channel:", channelId);
        if (channelId) popoutChannel(channelId);
      });

      toolbar.insertBefore(btn, toolbar.firstChild);
      console.log("[KTGCord] Popout button injected.");
    });

    observer.observe(document.body, { childList: true, subtree: true });
  }

  function injectStyles() {
    const style = document.createElement("style");
    style.textContent = `[title="Pop Out Channel"]:hover svg { color: #dbdee1 !important; }`;
    document.head.appendChild(style);
  }

  // ── Boot ───────────────────────────────────────────────────────────

  function waitForDiscord() {
    if (document.querySelector('[class*="app_"]')) {
      injectPopoutButton();
      injectStyles();
      console.log("[KTGCord] Ready.");
    } else {
      setTimeout(waitForDiscord, 500);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", waitForDiscord);
  } else {
    waitForDiscord();
  }
})();
