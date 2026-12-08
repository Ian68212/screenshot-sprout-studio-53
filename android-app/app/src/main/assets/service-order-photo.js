// Runs only in the visible Bling order editor. The site's own controls perform the upload and save.
function serviceOrderPhoto(order, number, token, phase) {
    const origin = "https://www.bling.com.br";
    const editor = origin + "/ordem.servicos.php#edit/" + order;
    const filename = "OS-" + number + "-" + token + ".jpg";
    const visible = el => el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
    const text = el => (el?.textContent || "").trim();
    const single = elements => elements.length === 1 ? elements[0] : null;
    const heading = () => single([...document.querySelectorAll("h1")].filter(visible));
    const numberOnPage = () => /^Ordem de servi[çc]o\s*[-–#]\s*(\d+)$/i.exec(text(heading()))?.[1];
    const correct = () => location.href === editor && numberOnPage() === number;
    if (location.href !== editor || !numberOnPage()) return "wait";
    if (!correct()) return "wrong";

    const state = window.rodrinoxOrderPhotoState ??= { token };
    if (state.token !== token) return "inspect";
    const tab = single([...document.querySelectorAll('a[href="#attachments"]')].filter(visible));
    if (!tab) return "inspect";
    const panel = document.getElementById("attachments");
    if (!visible(panel)) {
        if (!state.tabOpened) { state.tabOpened = true; tab.click(); }
        return "wait";
    }
    const fileCell = container => single([...container.querySelectorAll("td")].filter(el => visible(el) && text(el) === filename));
    const dialogs = [...document.querySelectorAll('[role="dialog"]')].filter(visible);
    const dialog = single(dialogs.filter(el => text(document.getElementById(el.getAttribute("aria-labelledby"))) === "Anexar"));
    const button = (container, label) => single([...container.querySelectorAll("button")].filter(el =>
        visible(el) && !el.disabled && (text(el) === label || el.getAttribute("aria-label") === label)));
    if (phase === "verify") {
        return !state.saveClicked && fileCell(panel) ? "confirmed" : "inspect";
    }
    if (phase === "saving") return "wait";
    if (fileCell(panel) && !dialogs.length && phase === "uploaded") {
        const save = button(document, "Salvar");
        if (!save || state.saveClicked) return "inspect";
        state.saveClicked = true;
        save.click();
        return "save";
    }
    if (!dialog) {
        if (dialogs.length || phase !== "prepare") return "inspect";
        const add = button(panel, "Anexar arquivo");
        if (!add) return "inspect";
        if (!state.opened) { state.opened = true; add.click(); }
        return "wait";
    }
    if (phase === "uploaded") {
        const uploaded = fileCell(dialog);
        if (uploaded && !state.selected) { state.selected = true; uploaded.click(); }
        return "wait";
    }
    const input = single([...dialog.querySelectorAll('input[type="file"]')]);
    if (!input || input.disabled) return "inspect";
    if (!state.listening) {
        state.listening = true;
        const receive = event => {
            if (typeof event.data !== "string" || !event.data.startsWith(token + ":")) return;
            window.removeEventListener("message", receive);
            if (!correct() || !input.isConnected || !visible(dialog)) return;
            const binary = atob(event.data.slice(token.length + 1));
            const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
            const transfer = new DataTransfer();
            transfer.items.add(new File([bytes], filename, { type: "image/jpeg" }));
            input.files = transfer.files;
            input.dispatchEvent(new Event("change", { bubbles: true }));
        };
        window.addEventListener("message", receive);
    }
    return "ready";
}
