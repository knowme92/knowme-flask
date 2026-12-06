/* Auto-refresh the private owner workspace when an external AI saves a new draft. */
(() => {
    "use strict";

    const root = document.querySelector("[data-kn-workspace-poller]");
    const frame = document.getElementById("knWorkspacePreviewFrame");
    const empty = document.getElementById("knWorkspaceEmpty");
    const revisionLabel = document.getElementById("knWorkspaceLiveLabel");
    const savedAtLabel = document.getElementById("knWorkspaceUpdatedAt");
    if (!root || !frame || !empty) return;

    const latestUrl = root.dataset.latestUrl;
    let currentRevision = Number(root.dataset.currentRevision || 0);
    let timer = 0;
    let checking = false;
    let stopped = false;

    const schedule = (delay = 5000) => {
        window.clearTimeout(timer);
        if (!stopped && !document.hidden) timer = window.setTimeout(checkLatest, delay);
    };

    async function checkLatest() {
        if (stopped || checking || document.hidden) {
            schedule();
            return;
        }
        checking = true;
        try {
            const response = await fetch(latestUrl, {
                method: "GET",
                credentials: "same-origin",
                cache: "no-store",
                headers: { "Accept": "application/json" }
            });
            if (response.status === 401 || response.status === 403) {
                stopped = true;
                return;
            }
            if (response.redirected || !response.ok) {
                if (response.redirected || response.status === 401 || response.status === 403) stopped = true;
                throw new Error("Workspace status is temporarily unavailable");
            }
            const contentType = response.headers.get("content-type") || "";
            if (!contentType.includes("application/json")) throw new Error("Workspace status returned an unexpected response");
            const data = await response.json();
            const nextRevision = Number(data.revision || 0);
            if (data.has_draft && nextRevision > currentRevision && typeof data.preview_url === "string") {
                currentRevision = nextRevision;
                root.dataset.currentRevision = String(nextRevision);
                frame.src = data.preview_url;
                frame.dataset.revision = String(nextRevision);
                frame.hidden = false;
                empty.hidden = true;
                if (revisionLabel) revisionLabel.textContent = `LIVE DRAFT PREVIEW · REVISION ${nextRevision}`;
                if (savedAtLabel) savedAtLabel.textContent = data.created_at ? `Last saved ${data.created_at}` : "A new draft is ready";
            }
        } catch (_error) {
            // A transient network issue should not interrupt the displayed draft.
        } finally {
            checking = false;
            schedule();
        }
    }

    document.addEventListener("visibilitychange", () => {
        if (document.hidden) window.clearTimeout(timer);
        else schedule(300);
    });
    window.addEventListener("pagehide", () => {
        stopped = true;
        window.clearTimeout(timer);
    }, { once: true });

    schedule(1200);
})();
