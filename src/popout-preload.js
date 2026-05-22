const { ipcRenderer } = require("electron");

// Expose a function for the popout window to send messages
window.addEventListener("DOMContentLoaded", () => {
  // Parse channelId from the page
  const meta = document.querySelector('meta[name="ktgcord-channel"]');
  const channelId = meta ? meta.content : null;

  // Allow injector to push new messages into the popout
  window._ktgcordAddMessage = (html) => {
    const container = document.getElementById("messages");
    if (!container) return;
    container.insertAdjacentHTML("beforeend", html);
    const isNearBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight < 100;
    if (isNearBottom) {
      container.scrollTop = container.scrollHeight;
    }
  };

  // Handle input sending
  const input = document.getElementById("input");
  if (input && channelId) {
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        const content = input.value.trim();
        if (!content) return;
        ipcRenderer.send("ktgcord-popout-send", { channelId, content });
        input.value = "";
      }
    });

    input.addEventListener("input", () => {
      input.style.height = "auto";
      input.style.height = Math.min(input.scrollHeight, 120) + "px";
    });
  }
});
