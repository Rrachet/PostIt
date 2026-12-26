// The board shows the shop's name as it is typed.
const f = document.getElementById("shop"), name = document.querySelector(".board-name"), sub = document.querySelector(".board-sub");
f.addEventListener("input", () => {
  name.textContent = f.elements.name.value || "Your shop name";
  sub.textContent = [f.elements.area.value, f.elements.city.value].filter(Boolean).join(", ") || "Area, City";
});
