// Flat illustrations drawn in code, one scene per kind of place.
// Each scene sits in a round sky "dome" over a small green island, so cards
// look alike without needing any image files.

const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

const C = {
  sky: "#bfe4f1", sky2: "#d9f0f7", sun: "#f9c74f", cloud: "#ffffff",
  hill1: "#a7d48b", hill2: "#7dbb6a", grass: "#5d9b45", dark: "#3d6e2f",
  water: "#7fcbe9", water2: "#5bb4dc", sand: "#f3d79c", red: "#d9534f",
  roof: "#b23b36", wall: "#f4e3c3", brown: "#9c5a3c", wood: "#c98b55", night: "#26335a",
};

const cloud = (x, y, s = 1) =>
  `<g fill="${C.cloud}" opacity=".9" transform="translate(${x} ${y}) scale(${s})"><ellipse cx="0" cy="0" rx="20" ry="7"/><ellipse cx="10" cy="-5" rx="12" ry="8"/><ellipse cx="-8" cy="-3" rx="9" ry="6"/></g>`;
const tree = (x, y, s = 1, c = C.grass) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-2" y="-4" width="4" height="14" fill="${C.brown}"/><circle cx="0" cy="-12" r="11" fill="${c}"/><circle cx="-6" cy="-6" r="7" fill="${c}"/><circle cx="6" cy="-6" r="7" fill="${c}"/></g>`;
const palm = (x, y, s = 1) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 0 C 2 -20 4 -35 10 -50" stroke="${C.brown}" stroke-width="5" fill="none" stroke-linecap="round"/>
   <g fill="${C.grass}" transform="translate(10 -50)"><path d="M0 0 C -12 -10 -26 -6 -32 4 C -20 -2 -10 -2 0 0z"/><path d="M0 0 C 12 -12 26 -8 32 2 C 20 -4 10 -3 0 0z"/><path d="M0 0 C -4 -16 4 -26 14 -28 C 6 -20 3 -10 0 0z"/><path d="M0 0 C -14 2 -22 12 -22 22 C -16 12 -8 5 0 0z"/></g></g>`;

// Each scene draws only what stands on the island (x 40..280, ground at y≈150).
const SCENES = {
  beach: () => `
    <rect x="40" y="128" width="240" height="40" fill="${C.water}"/>
    <path d="M40 140 q20 -6 40 0 t40 0 t40 0 t40 0 t40 0 t40 0" stroke="${C.cloud}" stroke-width="3" fill="none" opacity=".7"/>
    <path d="M150 168 Q200 120 290 150 L290 175 L150 175z" fill="${C.sand}"/>
    ${palm(240, 152, 1.05)}
    <g transform="translate(195 150)"><path d="M0 0 L0 -34" stroke="#6b4c3b" stroke-width="3"/><path d="M-26 -30 Q0 -52 26 -30z" fill="#f07c4a"/><path d="M-26 -30 Q-13 -46 0 -48 Q-8 -40 -9 -30z" fill="#fff" opacity=".8"/><path d="M9 -30 Q8 -40 0 -48 Q13 -46 26 -30z" fill="#fff" opacity=".8"/></g>
    <path d="M70 145 l30 0 l-6 8 l-20 0z" fill="${C.wall}"/><path d="M85 145 l0 -26 l14 20z" fill="#fff"/>`,
  sight: () => `
    <g transform="translate(160 150)">
      <rect x="-60" y="-44" width="120" height="44" fill="#c98f6a"/>
      <rect x="-74" y="-70" width="30" height="70" fill="#b5785a"/><rect x="44" y="-70" width="30" height="70" fill="#b5785a"/>
      ${[-74, -64, -54, 44, 54, 64].map((x) => `<rect x="${x}" y="-78" width="8" height="10" fill="#b5785a"/>`).join("")}
      ${[-60, -46, -32, -18, -4, 10, 24, 38, 52].map((x) => `<rect x="${x}" y="-52" width="8" height="10" fill="#c98f6a"/>`).join("")}
      <path d="M-14 0 v-22 a14 14 0 0 1 28 0 v22z" fill="#5a3b2e"/>
      <rect x="-64" y="-56" width="10" height="14" rx="5" fill="#5a3b2e"/><rect x="54" y="-56" width="10" height="14" rx="5" fill="#5a3b2e"/>
      <path d="M-59 -78 v-22 l16 6 -16 6" fill="${C.red}" stroke="#5a3b2e" stroke-width="2"/>
    </g>${tree(60, 150, 0.9)}${tree(262, 150, 1)}`,
  food: () => `
    <g transform="translate(150 150)">
      <rect x="-50" y="-48" width="100" height="48" fill="${C.wall}"/>
      <path d="M-58 -48 h116 l-8 -22 h-100z" fill="${C.red}"/>
      ${[-58, -38, -18, 2, 22, 42].map((x, i) => `<path d="M${x} -48 q10 12 20 0" fill="${i % 2 ? C.red : "#fff"}"/>`).join("")}
      <rect x="-36" y="-34" width="28" height="20" fill="${C.water2}" opacity=".7"/><rect x="10" y="-36" width="20" height="36" fill="${C.brown}"/>
      <rect x="-40" y="-82" width="80" height="14" rx="7" fill="${C.wood}"/><text x="0" y="-71.5" font-size="10" text-anchor="middle" fill="#fff" font-family="sans-serif" font-weight="700">EAT</text>
    </g>
    <g transform="translate(240 150)"><rect x="-18" y="-20" width="36" height="5" fill="${C.wood}"/><rect x="-2" y="-16" width="4" height="16" fill="${C.wood}"/><path d="M-2 -40 v20" stroke="#6b4c3b" stroke-width="2"/><path d="M-22 -38 Q-2 -56 18 -38z" fill="#f07c4a"/></g>
    ${tree(62, 150, 0.85)}`,
  nature: () => `
    <path d="M40 150 L110 60 L150 110 L190 50 L280 150z" fill="#8a9bb0"/>
    <path d="M110 60 L98 76 L110 72 L122 78z M190 50 L176 68 L190 63 L204 70z" fill="#fff"/>
    <path d="M168 90 q6 30 0 60 h16 q-6 -30 0 -60z" fill="${C.water}"/>
    <ellipse cx="176" cy="152" rx="26" ry="6" fill="${C.water2}"/>
    ${tree(70, 150, 1, C.dark)}${tree(92, 152, 0.8)}${tree(240, 150, 1.1, C.dark)}${tree(262, 152, 0.8)}`,
  nightlife: () => `
    <g transform="translate(160 150)">
      <rect x="-70" y="-60" width="44" height="60" fill="#3b4a7a"/><rect x="-20" y="-88" width="46" height="88" fill="#46588f"/><rect x="32" y="-50" width="40" height="50" fill="#3b4a7a"/>
      ${[[-62, -50], [-46, -50], [-62, -32], [-46, -32], [-12, -78], [4, -78], [-12, -58], [4, -58], [-12, -38], [4, -38], [40, -40], [56, -40], [40, -22], [56, -22]]
        .map(([x, y], i) => `<rect x="${x}" y="${y}" width="9" height="11" fill="${i % 3 ? "#ffd66b" : "#6f80b8"}"/>`).join("")}
      <rect x="-26" y="-104" width="58" height="12" rx="6" fill="#e84393"/>
    </g>`,
  shopping: () => [70, 160, 250].map((x, i) => `
    <g transform="translate(${x} 150)">
      <rect x="-30" y="-26" width="60" height="26" fill="${C.wood}"/>
      <path d="M-36 -26 h72 l-6 -18 h-60z" fill="${["#f07c4a", "#2f9e8f", C.red][i]}"/>
      ${[-36, -24, -12, 0, 12, 24].map((sx, k) => `<path d="M${sx} -26 q6 8 12 0" fill="${k % 2 ? "#fff" : ["#f07c4a", "#2f9e8f", C.red][i]}"/>`).join("")}
      <circle cx="-14" cy="-30" r="5" fill="${C.sun}"/><circle cx="-4" cy="-31" r="5" fill="${C.red}"/><circle cx="8" cy="-30" r="5" fill="${C.hill1}"/>
    </g>`).join(""),
  stay: () => `
    <g transform="translate(150 150)">
      <rect x="-48" y="-46" width="96" height="46" fill="${C.wall}"/>
      <path d="M-58 -44 L0 -84 L58 -44z" fill="${C.roof}"/>
      <rect x="-10" y="-28" width="20" height="28" fill="${C.brown}"/>
      <rect x="-38" y="-36" width="18" height="16" fill="${C.water2}"/><rect x="20" y="-36" width="18" height="16" fill="${C.water2}"/>
      <rect x="24" y="-80" width="10" height="20" fill="#8c3a2e"/>
    </g>
    <path d="M60 150 h40 M210 150 h52" stroke="${C.wood}" stroke-width="3"/>
    ${[60, 70, 80, 90, 100, 212, 222, 232, 242, 252, 262].map((x) => `<rect x="${x - 1}" y="138" width="3" height="14" fill="${C.wood}"/>`).join("")}
    ${tree(250, 150, 0.9)}`,
  other: () => `
    <g transform="translate(200 80)">
      <path d="M-26 0 a26 28 0 1 1 52 0 q-4 18 -18 26 h-16 q-14 -8 -18 -26z" fill="#f07c4a"/>
      <path d="M-8 0 a8 28 0 1 1 16 0 q-1 18 -4 26 h-8 q-3 -8 -4 -26z" fill="#ffd66b"/>
      <path d="M-8 26 l2 12 M8 26 l-2 12" stroke="#6b4c3b" stroke-width="1.5"/><rect x="-8" y="38" width="16" height="10" rx="2" fill="${C.brown}"/>
    </g>${tree(80, 150, 1.1)}${tree(110, 152, 0.8)}${tree(250, 150, 0.9)}`,
};

export function sceneSvg(category, seed = "", { night } = {}) {
  const h = hash(seed + category);
  const isNight = night ?? category === "nightlife";
  const sunX = 100 + (h % 120), sunY = 48 + ((h >> 3) % 20);
  const draw = SCENES[category] || SCENES.other;
  const id = "d" + (h % 100000);
  return `<svg viewBox="0 0 320 210" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs><clipPath id="${id}"><circle cx="160" cy="118" r="108"/><rect x="0" y="118" width="320" height="92"/></clipPath></defs>
  <g clip-path="url(#${id})">
    <circle cx="160" cy="118" r="108" fill="${isNight ? C.night : C.sky}"/>
    ${isNight
      ? `<circle cx="${sunX}" cy="${sunY}" r="12" fill="#f6f1c9"/><circle cx="${sunX + 6}" cy="${sunY - 4}" r="11" fill="${C.night}"/>
         ${[[90, 60], [130, 40], [230, 55], [250, 90], [70, 95], [190, 30]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.8" fill="#fff"/>`).join("")}`
      : `<circle cx="${sunX}" cy="${sunY}" r="18" fill="${C.sun}" opacity=".35"/><circle cx="${sunX}" cy="${sunY}" r="11" fill="${C.sun}"/>
         ${cloud(80 + (h % 40), 70, 0.9)}${cloud(220 + (h % 30), 50, 0.7)}`}
    <path d="M40 150 Q100 92 170 140 T300 130 L300 160 L40 160z" fill="${isNight ? "#4f6b5a" : C.hill1}"/>
    <path d="M20 152 Q70 120 130 150 L20 160z" fill="${isNight ? "#41594b" : C.hill2}"/>
  </g>
  <path d="M28 152 Q160 138 292 152 Q300 162 286 170 Q250 176 240 190 Q226 200 208 190 Q190 182 170 196 Q150 206 132 194 Q114 182 96 192 Q78 200 66 186 Q58 174 36 170 Q20 162 28 152z" fill="${isNight ? "#3e6a3a" : C.grass}"/>
  <path d="M70 176 v-8 M76 178 v-10 M250 174 v-8 M256 176 v-10 M160 184 v-8" stroke="${C.dark}" stroke-width="3" stroke-linecap="round"/>
  ${draw()}
</svg>`;
}
