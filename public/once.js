// Stops a double tap from sending a form twice.
for (const f of document.querySelectorAll("form.once")) f.addEventListener("submit", () => setTimeout(() => { for (const b of f.querySelectorAll("button")) b.disabled = true; }));
addEventListener("pageshow", () => { for (const b of document.querySelectorAll("form.once button")) b.disabled = false; });
