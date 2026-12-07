"use strict";

// Only link to the cinema chain that owns the selected venue.
function officialBooking(raw, name) {
  const chains = [
    ["CGV", "cgv.co.kr"], ["롯데시네마", "lottecinema.co.kr"],
    ["메가박스", "megabox.co.kr"], ["씨네Q", "cineq.co.kr"]
  ];
  const chain = chains.find(([brand]) => name.startsWith(brand));
  if (!chain || typeof raw !== "string") return null;
  try {
    const url = new URL(raw);
    const host = url.hostname;
    if (url.protocol === "https:" && !url.username && !url.password &&
        !url.port && (host === chain[1] || host.endsWith("." + chain[1]))) return url.href;
  } catch {}
  return null;
}

function bookingLinks(options, cinema, time) {
  const links = [];
  for (const option of options || []) {
    const href = officialBooking(option.url, cinema);
    if (!href || links.some(link => link.href === href)) continue;
    const link = document.createElement("a");
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener";
    link.className = "round-booking";
    link.textContent = time + (options.length > 1 && option.room ? " · " + option.room : "") + " 예매";
    links.push(link);
  }
  return links;
}
