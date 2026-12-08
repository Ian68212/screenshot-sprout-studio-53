// Only the selected service-order editor receives the photo. Authentication is handled by Bling.
function serviceOrderPhoto(id, number, token, filename, phase, attempted) {
    const trusted = () => ["https://www.bling.com.br", "https://bling.com.br"].includes(location.origin)
        && location.pathname === "/ordem.servicos.php" && location.hash === "#edit/" + id;
    const visible = el => !!el?.getClientRects().length;
    const label = el => (el?.innerText || el?.textContent || "").trim().replace(/\s+/g, " ");
    const orderMatches = () => trusted() && [...document.querySelectorAll("h1")].some(el =>
        visible(el) && new RegExp("^Ordem de serviço\\s*[-–#]\\s*" + number + "$", "i").test(label(el)));
    const control = (root, name) => [...root.querySelectorAll("button,a,[role=button]")].find(el => visible(el) && label(el) === name);
    const cell = root => [...root.querySelectorAll("tbody td")].find(el =>
        label(el) === filename || [...el.querySelectorAll("a,span")].some(child => visible(child) && label(child) === filename));
    if (!/^[1-9]\d{0,17}$/.test(id) || !/^[1-9]\d{0,17}$/.test(number) || !orderMatches()) return "wait";
    if (!(new RegExp("^OS-" + number + "-[a-f0-9]{32}\\.jpg$")).test(filename)) return "error";

    const state = window.rodrinoxPhotoTransfer ||= { token, requested: false };
    if (state.token !== token || state.error) return "error";
    const panel = document.querySelector("#attachments");
    if (!visible(panel)) {
        const tab = [...document.querySelectorAll('a[href$="#attachments"]')].find(visible);
        if (tab && !state.tabOpened) { state.tabOpened = true; tab.click(); }
        return "wait";
    }
    if (!panel.querySelector("tbody td")) return "wait";
    const present = !!cell(panel);
    if (phase === "verify") return present && !state.changed ? "confirmed" : "wait";
    if (phase === "commit") {
        const save = document.querySelector("#botaoSalvar");
        if (!present || !orderMatches() || !visible(save) || save.disabled || state.saveClicked) return "error";
        state.saveClicked = true;
        save.click();
        return "saving";
    }
    if (phase === "saving") return "wait";
    const dialog = [...document.querySelectorAll('[role=dialog],.ui-dialog')].find(d =>
        visible(d) && label(d.querySelector(".ui-dialog-title")) === "Anexar" && d.querySelector('input[type=file]'));
    if (present) {
        if (!state.changed) return "confirmed"; // A fresh editor already lists this exact photo.
        if (dialog) { dialog.querySelector(".ui-dialog-titlebar-close")?.click(); return "wait"; }
        return "linked";
    }
    if (!dialog) {
        const add = control(panel, "Anexar arquivo");
        if (add && !state.opened) { state.opened = true; add.click(); }
        return "wait";
    }
    if (attempted && !state.requested) {
        const search = dialog.querySelector('input[type=text]');
        if (!search) return "error";
        if (!state.searchAt) {
            state.searchAt = Date.now();
            search.value = filename;
            search.dispatchEvent(new Event("input", { bubbles: true }));
            for (const type of ["keydown", "keyup"]) {
                search.dispatchEvent(new KeyboardEvent(type, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
            }
            return "wait";
        }
        if (Date.now() - state.searchAt < 1000 || state.relinked) return "wait";
        const existing = cell(dialog);
        if (existing) {
            const link = control(existing.closest("tr"), "Anexar");
            if (!link) return "error";
            state.relinked = state.changed = true;
            link.click();
            return "wait";
        }
        if (search.value !== filename || dialog.querySelector("tbody tr") || !/Nenhum arquivo encontrado/i.test(dialog.innerText)) return "wait";
    }
    if (state.requested) return "wait";
    const input = dialog.querySelector('input[type=file]');
    if (!input || input.disabled) return "wait";
    state.requested = true;
    const receive = async event => {
        if (typeof event.data !== "string" || !event.data.startsWith(token + ":")) return;
        window.removeEventListener("message", receive);
        try {
            const bytes = Uint8Array.from(atob(event.data.slice(token.length + 1)), c => c.charCodeAt(0));
            const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(b => b.toString(16).padStart(2, "0")).join("");
            if (filename !== "OS-" + number + "-" + digest.slice(0, 32) + ".jpg" || !orderMatches() || !input.isConnected || !visible(dialog)) {
                state.error = true;
                return;
            }
            const transfer = new DataTransfer();
            transfer.items.add(new File([bytes], filename, { type: "image/jpeg" }));
            state.changed = true;
            input.files = transfer.files;
            input.dispatchEvent(new Event("input", { bubbles: true }));
            input.dispatchEvent(new Event("change", { bubbles: true }));
        } catch { state.error = true; }
    };
    window.addEventListener("message", receive);
    return "ready";
}
