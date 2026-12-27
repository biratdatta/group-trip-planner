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


const rock = (x, y, s = 1, c = "#8d8a80") => `<path transform="translate(${x} ${y}) scale(${s})" d="M-18 0 q2 -14 14 -18 q12 -2 18 8 q6 4 4 10z" fill="${c}"/>`;
const bulbs = (x1, x2, y) => { let o = `<path d="M${x1} ${y} Q${(x1 + x2) / 2} ${y + 14} ${x2} ${y}" stroke="#3b3b3b" stroke-width="1" fill="none"/>`; for (let i = 1; i < 8; i++) { const t = i / 8, x = x1 + (x2 - x1) * t, yy = y + 4 * 14 * t * (1 - t) * 1; o += `<circle cx="${x}" cy="${yy}" r="2.6" fill="${["#ffd66b", "#ff8fa3", "#8fd3ff"][i % 3]}"/>`; } return o; };
Object.assign(SCENES, {
  fort: SCENES.sight,
  restaurant: SCENES.food,
  mountain: SCENES.nature,
  club: SCENES.nightlife,
  market: SCENES.shopping,
  beachLighthouse: () => `
    <rect x="40" y="128" width="240" height="40" fill="${C.water}"/>
    <path d="M40 140 q20 -6 40 0 t40 0 t40 0 t40 0 t40 0 t40 0" stroke="#fff" stroke-width="3" fill="none" opacity=".7"/>
    ${rock(90, 150, 1.6)}${rock(118, 152, 1)}${rock(240, 154, 1.2, "#7c796f")}
    <g transform="translate(92 124)"><path d="M-9 0 L-6 -62 h12 L9 0z" fill="#fff"/>${[-50, -34, -18].map((y) => `<path d="M${-6 - (y + 62) * 0.05} ${y} h${12 + (y + 62) * 0.1} v8 h-${12 + (y + 62) * 0.1}z" fill="${C.red}"/>`).join("")}<rect x="-8" y="-72" width="16" height="10" fill="#ffd66b"/><path d="M-10 -72 L0 -84 L10 -72z" fill="${C.red}"/></g>
    <path d="M150 168 Q210 128 290 152 L290 175 L150 175z" fill="${C.sand}"/>${palm(255, 154, 0.9)}
    <path d="M178 143 l26 0 l-5 7 l-16 0z" fill="${C.wall}"/><path d="M190 143 l0 -22 l12 17z" fill="#fff"/>`,
  beachCove: () => `
    <rect x="40" y="132" width="240" height="36" fill="${C.water2}"/>
    <path d="M40 146 q20 -6 40 0 t40 0 t40 0 t40 0 t40 0 t40 0" stroke="#fff" stroke-width="3" fill="none" opacity=".6"/>
    <path d="M40 170 Q120 128 210 160 L210 176 L40 176z" fill="${C.sand}"/>
    ${palm(70, 156, 1)}${palm(100, 158, 0.8)}
    <g transform="translate(150 150)"><rect x="-20" y="-20" width="40" height="20" fill="${C.wood}"/><path d="M-28 -20 L0 -40 L28 -20z" fill="#d8b56a"/><rect x="-6" y="-14" width="12" height="14" fill="#6b4c3b"/></g>
    <g transform="translate(240 140)"><path d="M-22 0 h44 l-8 9 h-28z" fill="#e85d3c"/><path d="M0 0 v-30 l18 26z" fill="#fff"/><path d="M0 -30 l-14 26 h14z" fill="#f3e7c9"/></g>`,
  waterfall: () => `
    <path d="M40 150 L80 70 L130 60 L140 150z" fill="#7d8c74"/><path d="M180 150 L188 58 L240 66 L280 150z" fill="#6f7f68"/>
    <path d="M136 58 h48 l-4 92 h-40z" fill="${C.water}"/>
    ${[142, 152, 162, 172].map((x) => `<path d="M${x} 62 q3 40 -1 86" stroke="#fff" stroke-width="2.4" fill="none" opacity=".85"/>`).join("")}
    <ellipse cx="160" cy="152" rx="44" ry="9" fill="${C.water2}"/>
    ${[130, 146, 162, 178, 192].map((x) => `<circle cx="${x}" cy="146" r="${5 + (x % 3)}" fill="#fff" opacity=".9"/>`).join("")}
    ${tree(70, 152, 0.9, C.dark)}${tree(98, 154, 0.7)}${tree(236, 152, 1, C.dark)}${tree(262, 154, 0.75)}
    <path d="M80 70 q20 -8 50 -10 M188 58 q30 0 52 8" stroke="${C.dark}" stroke-width="6" stroke-linecap="round" fill="none"/>`,
  temple: () => `
    <g transform="translate(160 150)">
      <rect x="-64" y="-18" width="128" height="18" fill="#e9c69a"/>
      <rect x="-48" y="-46" width="96" height="28" fill="#f0d3a8"/>
      ${[-40, -22, 14, 32].map((x) => `<rect x="${x}" y="-44" width="8" height="26" fill="#d9a873"/>`).join("")}
      <path d="M-30 -46 Q-28 -84 0 -112 Q28 -84 30 -46z" fill="#e8834a"/>
      ${[-58, -70, -82, -94].map((y, i) => `<path d="M${-26 + i * 5} ${y} h${52 - i * 10}" stroke="#c9602e" stroke-width="3"/>`).join("")}
      <circle cx="0" cy="-114" r="5" fill="${C.sun}"/><path d="M0 -118 v-20 l16 6 -16 6" stroke="#6b4c3b" stroke-width="1.5" fill="#f07c4a"/>
      <path d="M-58 -46 Q-56 -66 -46 -74 Q-36 -66 -34 -46z M34 -46 Q36 -66 46 -74 Q56 -66 58 -46z" fill="#e8834a"/>
      <path d="M-10 -18 v-16 a10 10 0 0 1 20 0 v16z" fill="#7a3f22"/>
    </g>${tree(58, 152, 0.8)}${palm(262, 154, 0.75)}`,
  church: () => `
    <g transform="translate(160 150)">
      <rect x="-56" y="-60" width="112" height="60" fill="#fbf7ee"/>
      <rect x="-72" y="-86" width="26" height="86" fill="#fff"/><rect x="46" y="-86" width="26" height="86" fill="#fff"/>
      <path d="M-74 -86 L-59 -104 L-44 -86z M44 -86 L59 -104 L74 -86z" fill="#e7dcc6"/>
      <path d="M-34 -60 L0 -92 L34 -60z" fill="#fbf7ee" stroke="#e7dcc6" stroke-width="2"/>
      <path d="M0 -112 v20 M-7 -104 h14" stroke="#c9a46a" stroke-width="3" stroke-linecap="round"/>
      <circle cx="0" cy="-70" r="7" fill="#9fc9e0"/>
      <path d="M-12 0 v-26 a12 12 0 0 1 24 0 v26z" fill="#8a5a3c"/>
      ${[-64, 54].map((x) => `<rect x="${x}" y="-74" width="10" height="16" rx="5" fill="#9fc9e0"/>`).join("")}
      ${[-40, 28].map((x) => `<rect x="${x}" y="-44" width="12" height="20" rx="6" fill="#9fc9e0"/>`).join("")}
    </g>${palm(56, 154, 0.8)}${tree(266, 152, 0.85)}`,
  museum: () => `
    <g transform="translate(160 150)">
      <rect x="-70" y="-10" width="140" height="10" fill="#d8d2c4"/>
      <rect x="-64" y="-18" width="128" height="8" fill="#e6e0d2"/>
      ${[-54, -32, -10, 12, 34, 56].map((x) => `<rect x="${x - 5}" y="-62" width="10" height="44" fill="#f3efe6"/>`).join("")}
      <rect x="-66" y="-68" width="132" height="8" fill="#e6e0d2"/>
      <path d="M-72 -68 L0 -98 L72 -68z" fill="#efe9dc" stroke="#d8d2c4" stroke-width="2"/>
      <circle cx="0" cy="-80" r="6" fill="#c9a46a"/>
    </g>${tree(60, 152, 0.85)}${tree(262, 152, 0.85)}`,
  monument: () => `
    <g transform="translate(160 150)">
      <rect x="-40" y="-14" width="80" height="14" fill="#cdbfa8"/><rect x="-28" y="-24" width="56" height="10" fill="#d9ccb5"/>
      <rect x="-12" y="-96" width="24" height="72" fill="#e3d6bf"/><path d="M-12 -96 L0 -116 L12 -96z" fill="#d1c3aa"/>
      <rect x="-6" y="-80" width="12" height="20" fill="#cdbfa8"/>
    </g>${tree(78, 152, 1)}${tree(104, 154, 0.7)}${tree(232, 152, 0.9)}${tree(258, 154, 0.75)}`,
  viewpoint: () => `
    <path d="M40 152 Q120 60 210 98 L280 152z" fill="#8fbf74"/><path d="M150 84 Q190 76 210 98 L170 104z" fill="#7aae63"/>
    <g transform="translate(176 92)"><path d="M0 0 v-30" stroke="#6b4c3b" stroke-width="3"/><path d="M0 -30 h26 l-5 6 5 6 h-26z" fill="#f07c4a"/></g>
    <g transform="translate(128 112)"><rect x="-16" y="-6" width="32" height="5" rx="2" fill="${C.wood}"/><rect x="-14" y="-1" width="3" height="9" fill="${C.wood}"/><rect x="11" y="-1" width="3" height="9" fill="${C.wood}"/></g>
    <g transform="translate(100 124)"><circle cx="0" cy="-16" r="5" fill="#6b4c3b"/><rect x="-4" y="-11" width="8" height="14" rx="3" fill="#2b8a9a"/><path d="M4 -14 h8" stroke="#3b3b3b" stroke-width="3"/></g>
    ${tree(250, 150, 0.9, C.dark)}`,
  lake: () => `
    <ellipse cx="160" cy="146" rx="110" ry="20" fill="${C.water}"/>
    <path d="M70 146 q20 -4 40 0 t40 0 t40 0 t40 0" stroke="#fff" stroke-width="2.5" fill="none" opacity=".7"/>
    <g transform="translate(176 140)"><path d="M-22 0 h44 l-8 8 h-28z" fill="${C.wood}"/><path d="M-4 0 l8 -12" stroke="#6b4c3b" stroke-width="2"/><circle cx="-2" cy="-8" r="4" fill="#6b4c3b"/></g>
    ${[78, 84, 90, 244, 250].map((x) => `<path d="M${x} 150 q-2 -14 2 -22" stroke="${C.dark}" stroke-width="2.4" fill="none"/>`).join("")}
    ${tree(60, 146, 1, C.dark)}${tree(266, 146, 1.05)}${tree(110, 132, 0.6)}${tree(220, 130, 0.6, C.dark)}`,
  park: () => `
    <path d="M120 175 Q150 150 160 130 Q170 112 200 100" stroke="#e8d7a8" stroke-width="10" fill="none" stroke-linecap="round"/>
    ${[[60, 150, 1.1, C.dark], [86, 140, 0.8], [112, 152, 0.9], [210, 150, 1, C.dark], [236, 140, 0.8], [262, 152, 1.1], [176, 120, 0.7, C.dark], [140, 116, 0.6]].map(([x, y, s, c]) => tree(x, y, s, c)).join("")}
    ${[[96, 160], [190, 162], [230, 166]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="#ff8fa3"/><circle cx="${x + 6}" cy="${y + 2}" r="3" fill="#ffd66b"/>`).join("")}`,
  cave: () => `
    <path d="M50 152 Q90 60 160 58 Q240 60 274 152z" fill="#9a8f80"/>
    <path d="M110 152 Q118 92 160 90 Q204 92 212 152z" fill="#3b332b"/>
    <path d="M80 110 q20 -10 30 4 M210 96 q24 -4 32 16" stroke="#857a6b" stroke-width="4" fill="none" stroke-linecap="round"/>
    ${[124, 140, 160, 180, 196].map((x, i) => `<path d="M${x} ${92 + (i % 2) * 4} l4 ${12 + (i % 3) * 4} l4 -${12 + (i % 3) * 4}z" fill="#8a7f70"/>`).join("")}
    ${tree(64, 152, 0.8, C.dark)}${tree(262, 152, 0.8)}`,
  island: () => `
    <rect x="40" y="120" width="240" height="48" fill="${C.water}"/>
    <path d="M40 132 q20 -6 40 0 t40 0 t40 0 t40 0 t40 0 t40 0" stroke="#fff" stroke-width="3" fill="none" opacity=".6"/>
    <ellipse cx="170" cy="130" rx="50" ry="12" fill="${C.sand}"/><path d="M130 128 Q170 100 210 128z" fill="${C.hill2}"/>
    ${palm(176, 124, 0.9)}${palm(150, 126, 0.7)}
    <g transform="translate(80 146)"><path d="M-18 0 h36 l-6 7 h-24z" fill="#e85d3c"/><path d="M0 0 v-22 l14 19z" fill="#fff"/></g>`,
  cafe: () => `
    <g transform="translate(120 150)">
      <rect x="-44" y="-50" width="88" height="50" fill="#f3e3cf"/>
      <path d="M-52 -50 h104 l-6 -16 h-92z" fill="#6b8f71"/>
      ${[-52, -35, -18, -1, 16, 33].map((x, i) => `<path d="M${x} -50 q8.5 10 17 0" fill="${i % 2 ? "#6b8f71" : "#fff"}"/>`).join("")}
      <rect x="-32" y="-36" width="30" height="22" fill="#a7d3e6"/><rect x="10" y="-34" width="18" height="34" fill="${C.brown}"/>
      <rect x="-30" y="-82" width="60" height="12" rx="6" fill="${C.wood}"/><text x="0" y="-73" font-size="9" text-anchor="middle" fill="#fff" font-family="sans-serif" font-weight="700">CAFÉ</text>
    </g>
    <g transform="translate(228 132)"><path d="M-18 -18 h30 v14 a15 15 0 0 1 -30 0z" fill="#fff" stroke="#e1d6c4" stroke-width="2"/><path d="M12 -14 a7 7 0 0 1 0 12" stroke="#e1d6c4" stroke-width="3" fill="none"/><ellipse cx="-3" cy="-18" rx="15" ry="3" fill="#8a5a3c"/>
      ${[-10, -3, 4].map((x) => `<path d="M${x} -26 q-4 -6 0 -12 q4 -6 0 -12" stroke="#fff" stroke-width="2" fill="none" opacity=".9"/>`).join("")}<ellipse cx="-3" cy="12" rx="22" ry="4" fill="#fff" opacity=".9"/></g>`,
  bar: () => `
    <g transform="translate(130 150)">
      <rect x="-56" y="-44" width="112" height="44" fill="#4a3f6b"/>
      <rect x="-56" y="-14" width="112" height="14" fill="${C.wood}"/>
      ${[-40, -20, 0, 20, 40].map((x) => `<rect x="${x - 3}" y="-40" width="6" height="16" rx="2" fill="${["#ffd66b", "#ff8fa3", "#8fd3ff"][Math.abs(x / 20) % 3]}"/>`).join("")}
      ${bulbs(-60, 60, -50)}
    </g>
    <g transform="translate(232 150)"><path d="M-16 -56 h32 l-16 22z" fill="#ff8fa3" opacity=".9"/><path d="M0 -34 v28 M-10 -6 h20" stroke="#fff" stroke-width="2.4"/><circle cx="10" cy="-58" r="5" fill="#ffd66b"/><path d="M4 -56 l10 -16" stroke="#9fd8a0" stroke-width="2"/></g>`,
  nightmarket: () => `${bulbs(44, 280, 92)}` + [80, 160, 240].map((x, i) => `
    <g transform="translate(${x} 150)">
      <rect x="-30" y="-24" width="60" height="24" fill="#6b4c3b"/>
      <path d="M-36 -24 h72 l-6 -18 h-60z" fill="${["#e84393", "#f07c4a", "#2f9e8f"][i]}"/>
      <circle cx="-12" cy="-28" r="4" fill="#ffd66b"/><circle cx="0" cy="-29" r="4" fill="#8fd3ff"/><circle cx="12" cy="-28" r="4" fill="#ff8fa3"/>
    </g>`).join(""),
  mall: () => `
    <g transform="translate(150 150)"><rect x="-70" y="-62" width="140" height="62" fill="#e9eef2"/><rect x="-70" y="-70" width="140" height="10" fill="#2b8a9a"/>
      ${[-56, -30, -4, 22, 48].map((x) => `<rect x="${x}" y="-50" width="16" height="22" fill="#a7d3e6"/>`).join("")}<rect x="-14" y="-24" width="28" height="24" fill="#a7d3e6"/></g>
    ${[[70, "#f07c4a"], [96, "#e84393"], [250, "#2f9e8f"]].map(([x, c]) => `<g transform="translate(${x} 152)"><rect x="-10" y="-22" width="20" height="22" rx="2" fill="${c}"/><path d="M-5 -22 v-5 a5 5 0 0 1 10 0 v5" stroke="#6b4c3b" stroke-width="2" fill="none"/></g>`).join("")}`,
  farm: () => `
    ${[0, 1, 2, 3].map((r) => `<path d="M${50 + r * 8} ${150 - r * 10} Q160 ${132 - r * 10} ${270 - r * 8} ${150 - r * 10}" stroke="${r % 2 ? C.hill2 : C.dark}" stroke-width="8" fill="none" stroke-linecap="round"/>`).join("")}
    <g transform="translate(230 112)"><rect x="-18" y="-18" width="36" height="20" fill="${C.wall}"/><path d="M-24 -18 L0 -34 L24 -18z" fill="#c9602e"/><rect x="-5" y="-10" width="10" height="12" fill="${C.brown}"/></g>
    ${palm(70, 120, 0.8)}${palm(96, 118, 0.6)}`,
  adventure: () => `
    <rect x="40" y="126" width="240" height="42" fill="${C.water}"/>
    <path d="M40 138 q20 -6 40 0 t40 0 t40 0 t40 0 t40 0 t40 0" stroke="#fff" stroke-width="3" fill="none" opacity=".7"/>
    <g transform="translate(120 140)"><path d="M-30 0 q30 10 60 0 q-30 -8 -60 0z" fill="#f07c4a"/><circle cx="0" cy="-10" r="5" fill="#6b4c3b"/><path d="M-22 -16 l44 12" stroke="#3b3b3b" stroke-width="2.4"/></g>
    <g transform="translate(220 60)"><path d="M-30 0 Q0 -26 30 0 Q0 -10 -30 0z" fill="#e84393"/><path d="M-26 -2 L0 34 L26 -2" stroke="#3b3b3b" stroke-width="1" fill="none"/><circle cx="0" cy="38" r="4" fill="#6b4c3b"/><path d="M0 42 L-40 90" stroke="#3b3b3b" stroke-width="1" stroke-dasharray="3 3"/></g>
    ${palm(262, 150, 0.8)}`,
});

const NIGHT = new Set(["nightlife", "club", "bar", "nightmarket"]);
const VARIANTS = {
  beach: ["beach", "beachLighthouse", "beachCove"], sight: ["fort", "monument", "museum"], food: ["restaurant", "cafe"],
  nature: ["mountain", "park", "lake"], nightlife: ["club", "bar"], shopping: ["market", "mall"], stay: ["stay"], other: ["other", "viewpoint"],
};
const KEYWORDS = [
  [/water ?falls?|\bfalls\b|cascade|\bjharna/i, "waterfall"],
  [/night market|saturday night|sunday night|night bazaar/i, "nightmarket"],
  [/temple|mandir|devasth|\bmath\b|gurudwara|mosque|masjid|dargah|shrine/i, "temple"],
  [/church|cathedral|basilica|chapel|convent|\bse\b cathedral/i, "church"],
  [/\bfort\b|fortress|castle|qila|\bkilla\b|palace/i, "fort"],
  [/museum|gallery|heritage house|exhibit/i, "museum"],
  [/statue|memorial|monument|tomb|\bgate\b|arch\b|tower|minar/i, "monument"],
  [/lighthouse/i, "beachLighthouse"],
  [/view ?point|sunset point|lookout|\bpeak\b|\bhill\b|\btop\b/i, "viewpoint"],
  [/\blake\b|backwater|\briver\b|\bdam\b|lagoon/i, "lake"],
  [/\bcaves?\b/i, "cave"],
  [/scuba|\bdiv(e|ing)\b|parasail|kayak|water ?sports?|surf|rafting|snorkel|jet ?ski|paragliding|zip ?line|trek/i, "adventure"],
  [/island|\bisle\b/i, "island"],
  [/spice|plantation|\bfarm\b|vineyard|winery|tea estate|orchard/i, "farm"],
  [/sanctuary|national park|\bpark\b|garden|forest|reserve|\bzoo\b|botanical/i, "park"],
  [/caf[eé]|coffee|bakery|patisserie|tea room|brunch|breakfast/i, "cafe"],
  [/\bbar\b|\bpub\b|brewery|lounge|tavern|taproom/i, "bar"],
  [/club|casino|disco|\bparty\b/i, "club"],
  [/\bmall\b|boutique|emporium|store\b|outlet/i, "mall"],
  [/market|bazaar|\bflea\b|haat/i, "market"],
  [/beach|\bbay\b|\bcove\b|shore/i, null], // a beach: use the beach variants
];

// The scene for a place: its name first (falls, temple, church...), then its type, with variety.
export function sceneKey(name = "", category = "other", seed = "") {
  for (const [re, key] of KEYWORDS) {
    if (re.test(name)) { if (key) return key; category = "beach"; break; }
  }
  const v = VARIANTS[category] || VARIANTS.other;
  return v[hash(seed || name) % v.length];
}
export const placeArt = (p) => sceneSvg(sceneKey(p.name, p.category, p.id || p.name), p.id || p.name);

export function sceneSvg(category, seed = "", { night } = {}) {
  const h = hash(seed + category);
  const isNight = night ?? NIGHT.has(category);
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
