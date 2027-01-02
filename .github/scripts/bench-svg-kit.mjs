// Shared building blocks for the README benchmark SVGs (gen-speed.mjs,
// gen-footprint.mjs). Bun-inspired layout: one clean horizontal bar chart per
// scenario, brand logos on every row, "N× slower" callouts for the baseline,
// and auto-cycling scenario tabs driven by pure CSS animations (no JS), so the
// chart feels alive on GitHub while staying static-safe for reduced motion.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const assetDir = resolve(here, "../../.github/assets");

// ---- Animation timeline ----------------------------------------------------
// Three tabs share one 24 s loop; each tab owns an 8 s slot. Negative delays
// keep every element phase-locked so slot i becomes visible at t = i * SLOT_LEN.
export const CYCLE = 24;
export const SLOTS = 3;
export const SLOT_LEN = CYCLE / SLOTS;

export function slotDelay(i, extra = 0) {
  const base = i === 0 ? 0 : -(CYCLE - i * SLOT_LEN);
  return Number((base + extra).toFixed(2));
}

// ---- Palettes ----------------------------------------------------------------
export const PALETTES = {
  light: {
    bg: "#f5f6f8",
    border: "#e3e5e9",
    glowA: "rgba(37, 222, 156, 0.30)",
    glowB: "rgba(28, 183, 249, 0.24)",
    glowC: "rgba(113, 70, 241, 0.20)",
    dot: "rgba(9, 9, 11, 0.10)",
    panel: "#ffffff",
    panelBorder: "#e6e8ec",
    panelShadow: "rgba(16, 24, 40, 0.06)",
    rule: "#f0f1f4",
    text: "#0b0c0f",
    textSub: "#3f3f46",
    muted: "#6b6e78",
    faint: "#9a9da8",
    tabBg: "#eceef1",
    tabBorder: "#e0e2e7",
    pillBg: "#ffffff",
    pillBorder: "#d9dce2",
    pillShadow: "rgba(16, 24, 40, 0.10)",
    tileBg: "#ffffff",
    tileBorder: "#e3e5e9",
    shadcnTile: "#09090b",
    shadcnTileBorder: "#27272a",
    owrtBorder: "#d9dce2",
    shadcnBar: "#26272b",
    baseBar: "#dcdee3",
    ghostFill: "#f6f7f9",
    ghostStroke: "#cdd0d7",
    ghostHatch: "rgba(107, 110, 120, 0.22)",
    win: "#059669",
    heroA: "#0ea371",
    heroB: "#0891b2",
    heroC: "#4f46e5",
    auroraGlow: "rgba(15, 206, 206, 0.38)",
    spark: "#f59e0b",
  },
  dark: {
    bg: "#0f1014",
    border: "#25262d",
    panel: "rgba(255, 255, 255, 0.025)",
    panelBorder: "#1f2027",
    panelShadow: "rgba(0, 0, 0, 0.25)",
    glowA: "rgba(37, 222, 156, 0.20)",
    glowB: "rgba(28, 183, 249, 0.16)",
    glowC: "rgba(113, 70, 241, 0.20)",
    dot: "rgba(255, 255, 255, 0.07)",
    rule: "#1c1d23",
    text: "#fafafa",
    textSub: "#d4d4d8",
    muted: "#8b8d98",
    faint: "#5b5d68",
    tabBg: "#17181d",
    tabBorder: "#27282f",
    pillBg: "#25262d",
    pillBorder: "#393a43",
    pillShadow: "rgba(0, 0, 0, 0.35)",
    tileBg: "#17181d",
    tileBorder: "#2b2c34",
    shadcnTile: "#000000",
    shadcnTileBorder: "#3f3f46",
    owrtBorder: "#2b2c34",
    shadcnBar: "#f4f4f5",
    baseBar: "#2a2b33",
    ghostFill: "#15161b",
    ghostStroke: "#3a3b44",
    ghostHatch: "rgba(255, 255, 255, 0.07)",
    win: "#34d399",
    heroA: "#34d399",
    heroB: "#22d3ee",
    heroC: "#818cf8",
    auroraGlow: "rgba(15, 206, 206, 0.55)",
    spark: "#fbbf24",
  },
};

export function esc(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// Rough text width estimates for layout (mono digits vs. CJK glyphs).
export function monoWidth(str, size) {
  let w = 0;
  for (const ch of String(str)) {
    w += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? size : size * 0.6;
  }
  return w;
}

// ---- Brand logos (original vector assets) ------------------------------------
const AURORA_CONFIG_ICON = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAAXNSR0IArs4c6QAAADhlWElmTU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAAqACAAQAAAABAAAAQKADAAQAAAABAAAAQAAAAABlmWCKAAAdHUlEQVR4Ae1bd5Rc1Xn/vTJ9u3a1q23qqCGtCkUSMkUIDDLdh2aDjUMOsfEhwfHxMTnBx+CQkBNwd7Cx49im2BRjMPhQjRDYmCJRZclICEmobS+zO33mzcvvu+/dmdnVLhbJP85JrvbN7d/9vu9+7d73BPwfT8bR0u+6rvnxK69s3v9ef0eukGme1dkxc86c2acfOtgdGRoZQjadhVMsosjHJVAFWEM3pMCHfapDBjD5GVxpN+WPPzpVADA53w4EEI2FMWN6i9swrf7wc88+/0Qebry+Nnqoc/G8g/d85ztjhmFokBrKn801ilMOvPbam6p+/+qm9Yl44vxUOrkuV8jXugUn4BpGgJOrSIVB5sCVtdXfkTgYHjvYfWTflAurDg89zQuBQyLJKaOAQjHB3DFsOxMNhg+EY5EX25qaH9q8+VOvGsYlzgfDLfd6K5TrpZLs+Kp1G04a7On/XCKZXJfNZhtd1wlzQonNbpEESYOaNRUoIXqqPr3c0Y4pS41iRHmaY5tWJhiJ9NfW1f5q4eLF3/jNg3cd0tA/KLcm63zgge3BS6+44DO9PT03j46OnpTP5xq4dEB2W4+XtbkdbJCmUrPursg/qE8PO9ox3nremnquys2i6waJZ202lV06NDS8aMGilXsOH9h9eNyoSSpHMOCmBx4Ifu9fb7y2r7v/C+l08hjqZ5DEKi2eOF8xwW88GhImzpd6JQyp/3fhyFzZjaLrhHLZ7Mx0Jrlg/oLl7/Yc2ntQ9U3xM44BIvbXXfnZy/t7+75AAPNQdC1BUJ7JEBOuqGcK4LpZz68k1oOrrcJ46ONrGsoH53oNGUWoAadQaHWKTvu6U8/a+u47bw1ONbvC7AJnfuySZcNDw9dk0qn5JF71aaRp58YlVaXxFu7oLsnlEdMg43VdT1R90u+PK2sUe3yqJ85Rc6VxYprQJqwUuCqxz3GccGI0sWbXOzs+98ADD0R018S8xADufmxkZPiadCa1rOgUx0mGZ/W4BKmSReRR+PKnTIwPWnHKJ8PPpEcQlDk+nf5gqfutHKuZpmFWDCoVS4UJgLyqC0etxFGEVyjk69Pp1MZfP/7chcR9wgwPUokB133pK8cPDQ6dVMjnqzWWgr+CpO2+MnreRP3rjVGjFAWyjH6KUlYD5ddbX34VODapstfsjfPL0qMZreHr9abKtXmUfj2n6BaNVCrVvn37H89mc3iyuZ6Yu661f8++9YlEQvSmhIYA0k+lGdQD9EJSl8cj2Ktp8RZmFNkrLrOYYeiSzYulgsntNrIFgG2Gw7oPg1kp6bX1OqWOKQqyssm1JJfEVakKhUgqle669dZvnuC1jv+1/WosHo8fXygU6gRR5WNVh7e0x12PGQK8jBhraju5lCt7Nn6MjFXjSSSm1yOwZiHsFXNgz6jhGkSuewiFt/bCeXEXin1xIBRQjBB1UStzsuRaAAW+SgqoroxvG99FSXKKRiKRatr1/t7VVIMXJkaLigHPPvtsYyqdaqbhsJW/46pKjAlbAMojyad1fF06RHnVIJ/7rGrdcvN5mOuPR/BzFyC4sAWW7bCPgZpRRNBwYFy2BoU9vUh983HkntkGBO2SsHlqKywoM7ZUkWaNmB7gt1U2S2hOKaiiQVzAYaIGaRmuk8Kzvz/Z4OQLETFyKlVAUEW/WS+oqx5awixt4jibnXq6m83BuvBMBL92LewFs9llwiXtsg6jSsU3IdKa24Lq265E5LJ1SkUEBw+Gt5I2iuV1SwNkaDnphcstXomxTCGfawLiR9gBxQAHxVriESoxwAfgwePvBMClKgsaKWlT7bqQo24ftwzWZ6+AG6uhKArxFm0Bcz6+wfByidwjYUS/dD6CK+cAuYKCJcgpmMxLasHyh02MEq1ioUji7dDEuYoBnR3NK8ORcDOjKPbrJb2hR+gfm4VoPUppq6830ib+U+yIWx2Dfc1VQF0j/ZHJg6DNJ8AnyDjB5u4zsqa3ZezlPbSHbnUVwp8/F0aYuPrSKDC9R6/Ihg+dKKOGiL+pbV4JgmKAI1gUxYZ7SbkgobySUt3JXAZKl5YYD1dP/8XiI5uFddppMBcv5w5zTSdIYkkwiRYGOE6ITJA2PmSGGiPMyLmwVi1A4IzlcDO50jpqaVmQyc+8ylH+co5RpKdhKtGopyoGZNOZeMFxstqByK7SRh05mjAEjALFXzGUGqLk0m44NGzTmmCfcwlrEZj5ADsoeY7suOy+nxdCvD8IqEckQkkFVcQJBBG89KOwGmrIGOLhLaYMY3ntEhIsVCR/bEWLV1RGR7Y1Ij/jkmKAZZlhXkZwKzwI4ksVZUq0K8ZraiuapCjNusvNZWGvPw/G3OUws0GKP6PQfBAGCTa48zyroGjF1OMUhQkeI4qUAB494BaoRIvmwDpjjScFPiqathIT9IKVuEzW5veX5btygu+twtHwNDtohbUTkCECazJ4uk0jJKMUF2USdx9NbbA2fAJ2LgyzIE8IphOhRJERhaCSCOul7cCrf6JhFLvgqYQjOdVCbIVjBug9zoA5nadwujGNi6wj5fLasujRJM7SgcqE4Qp3SohFGSvRoblc0vEJkzQCSlIq+5wcgqddjkjLQhIaguUIA6gGJNxg3bDrYT38FNLX34jUdV9F8dHfoRisJo1UBSFebIQ8lALnmLmwNq6nXch5qlW5DssahwnNk1cZ/fBaTegbd8aRwYroseHE/mwmN6ojQLEBot86IpFiZVJdvnwIAMUw0f3GWahZexkCaZuPBSvL3SfhZiHGpwqBA8PI3f8gd54xAAOk/D0PA90jXIuqIV5CSQQ9hLhJMY7nnE4pmE7J8u4ZBQeFy0SEKpGbpCwhscS3k3R5DMgVcgkixXjVS8oYTmSxonI855WBYrvqKhYQW3sFQtXtsDMuAll6XZpVO2ODl1WwUYvi448hd3AfDMuCaZHgPe/DeeRpFANREk8VUG7SkwZHYoaO2bDO3UgbQh9ZkfS6FU1ecSLO/gBRbZMikEHmCCYoCWhoqJ8XDofrtMgriiZC51R9uhu3DtsNp4Bg43w0LL8YIe5+kOsEUibslIFglnkuxN0/iNxzv+ZVBb2CJJkXsFH49ZMwDg1RCjyXKOrguUyqBOg9ztoIc0arnG29ed5UNX8cHj7M0qCKgpxUeLPFSCgsgc64pBhA0ZeOEjx1w1vZ4JeValROJxEyyS06qOm6mMFcC0W/yIe7n2NYTymwUswZBRaevAu5nn0wTE8NOZWd3OVD3XAefIxlxikk3osbAmQqzwQFMqOlE9bHzmW7nPTLSeYrGOWmKUsuLcBUnYoBPDMPFfKFtLYBSgU4RWbJouI81eLS4IMq9VFzwtOXomnBRdx9E4EM1BNKknAyIlSgPdjzDpLP38998CINTYgCRSlwHnkMxr5uwuaO0xYYNIQG4waTTDCpGsY5l8OaPZ8usqSlRORDJNm5KZJiQCAQqGIswMtPPY6598fM/6ciQxLAdjWJANVoKljjok8iFmzmzjt8qP++BARoA0I5E6lNP0E+3sdrfO+igwZJzoMqGSZD4aEhOPfe5xFOKbDINIuewyLxdBMMp5thnX0JmVE2hv70o8xcww5Yonu+/pWn0dQC/QODe9Lp7AgRjFQKWpkhHKTcQkkAFPEudz/WuBLN7R+l3jOQ4RUqpRrEnwSQWMNGZu/biL/xKFyKvi88AoyP0kwWWaZXKL67B6GEiXA+Slg2wrkAAjSEYrxTtovkyR9H8ZlHkd/NGELsiAeCcCrSZG1+N3lHQc4cEQkqBlRXV02zQ3aEkadHmEJVoAmaHtpezYMmZQ+Sibb5n0KVxQMPLb8woGhxRoCs4wDhWc8ffoR8cpBWWC1Vkh6e0JSPR00NzCv/CsGNlyLAmMHKMyaViJDrmrS6ARrROsYFxVAr9q2/CkO7/548o23wuSmZKgpSfpuHZeUvjSAvO3gdoAWv1Kmwsm07yKDGUu5FdWniPZiVxOuZLoOemmknoqXpFBo87iYPD2LfijZzIs7rDiR6XsHQzqdKu6/xU7dODHBw0omwrvtbGHMWw01TLbKOkh6T3DN5M1ewiBWZyYs0hKlac+aeg/zc+zC65zVaWU+aNcypiReMPdWbcBeiSFHq3Ns3tDeTzsbFWE4GcCIDRDX4ahDHzL0cNXYtfT0tf5bir54iLJ7qgjkHvW/+GNnMCGF6cAWOU6C4cx37uk8j9PWbYM7t5Pk/SYblGALzmkyYqHKWmfMkT0a4fBwEo3VoP+lqhbjGsxK3yrIaNO5HeiNHDFEMmNXZelxVTaxZro8kSYgr0lDBDpa9doFQpDWub+zCjIZVDHbE6BVIfIGSwLI8PAGOHfg9BvY/p9yeNprFNI+4M6Yh8s0vInTNxZQY3hEVaDH5rpNbTsJp5ChJDokWwiUXhjgcp3IypHbJmaibc6LyCJoJgrOkiXWvVfUYlmkTDRqXCUk1JJOZ3nwun6IbrJVgSBFP41Nmlw9a9JYA3EgIM044H+FiLUWXhxW5AKF2FQtEVN3p5XBw+w+Ry43S8lNfxQLxhijwkcUI33gVrM6ZcFIprkMXR9CGQZ1nKOKSAQ4fi5ZUtsIRo0S1MFNkToIBIdcIMKZsPeETiO+jGrBbbIHgNDXxQjGveng7OpkNUJsTDAdrbNsKCvECTKCpnEWdS0kZHuquedyxiKxcqk4WBkXaoORwA2n5Xdg0WCO9z2Fw4A+UJBLGiw1EAoj83Vmo/vbVsDsbeO+XJNHcdT4Sg5ky2WdAMUjGh2gIOS86mEWgh30jFgr5MG14DOm8jVDT8ahpX0G68uXTjSBaRlaoKCfurMnEBi2MpT4lAQZDOUW77MYEIF7V/+UgRCIInLcBQ03coTd59mdM74jLk93idhpOCnve/SEtf0KJv716Lok/G6ETGMjk6SXyWbbTt6OgGMQ9p9GU3ecuU3rMnn4U7r0byQNxVF9+OyUqRvgMiiQOF54Rh2CsFTOWfxojB19HQYwp15UYw6QVlvyIxL3jhY/E0vKMS4oBmXw+Tf0nGSL2HrEySpcEpCrLZeWG1bCWLkNvLIv3uwYx72WToW4Y8jqFBw4KG3fNjMLsmoXIlacg/NEuSh4lgac/rVqG7DiFXMIhk7ojEbDNmAFPP438HT9Aft8+IFaNseWvoWYu7wWyVAteaRl5ziC9DtVqxuyTETrxPCCxk54iBL7XwED/AEZGRukmi7DpJRjccR1vX2xaARYVvarR/1ENoWBIIsGAqIBOmmi5TVSYyw5Ho7DP3gA3zFsdIr/jzGEMt6XRtoOXmXGbFz8ORmel4H6e3mEmP+CIErxgLGrC6QLToI6LyojOiLsrRiwEeoeR//c7kHr0SXWuMChlbiGD0U3/gfrpJ9PDBFGgp5kezWLtMgfrFllY0DoNddV3yGsEgYp0OoOenl68te2P+OVDj+C5zTTCg4MIaHdp0dBMpQJDg4PvpTOMBE1GgnJ5KHwQbCUxJ+9JBC39qathLjyGRDF8JQvkyH5oZRKHjxujOEu9wNMevQF5bdJsF+kK1R5wugeOkGjlvbMX8whD3pf/iOQtP0Z61x51G+ztmrhAC+l9f0Dm7WcwbeHZOJPrXLougM6WKJESqJVI8ludqhjmzZujnnM/dhYZsR13/vCnePDBh5DncVpCoSkjwbrqqpZgIBirEAAhXSWlErIWd91afwpPONwdwjLU/T6JYBAkFLsMVw1GcKZomRi0EsniVH3FEi5wEZ581bjCjx5D/PsPw8lkYfK9gNAk1l+GyXblMmnY++7FV284DeuWVqkesTUqrBF743GV7V7ybr0YPfKAdfyqFVh4+3yccvIafOvb30cmk7EyGW8/9HjJlQBlRXHlTKtTBWARXXFjZmsrjJkdXJydYpCEKGEMYdKIljB3aQc8ErxcaRDHiH8XhA2bEHZ1I/X1J5Dc9CYlhkwjwpLk0ko0TZJDmCtXduHOO76MrqW8MJHF/B2SIfJlWV9/HHve66e+MyRvb0Bra315DOfHYlFcevFFWLxkEX777Gbz4MGDwtdxydMgvkjnAsL8UvLwEIxZ4mJGQy1FNuYRr1jPfZWrK+oyaWPuqYXylaJuXiN5pTpJHAmnIXQffROjfA+YOTTAXeclqb+isEskQHIJlTs7WnHH976Orq7ljAe8vREMvaO9ywizgMcI6wfffx61VTU4/+NLcf31ZyrGySapeIa4W7aFVcu7jOVLj53Gt98rbnLdvTeJHvpJrR9PJIbzTj6j7wOkTxAR0VWJFVeiEHUrQ/CUAPXiUiRBHm6zqstHJbLlnMalBVvmbLPp3vYNIv2Pv8LADT9Htm8EFonnSA3eL3nrhhhoffXGG7ByBYmXMwxTjpHm44+/iNe27lABVyLJYOv9OKKhGr7wqkF/r8P3MVnk8kW8/W4PNm3Zi6zgTFwEBmmbGYvF/ubLmUxHaTEWlAQ0NdS3h4Lhau0FfLLL42iQ3MPdcPt4qqvlp4Ek1KRU8KZFqQedr88IEisyLGyVPp4M7aE4ig+/guS9zyN7oJ93HmSGotzbJa9cXqpAj7Fx46m4+OILFeKCkxB/912P47vfeQSNTY247NL16O1LYcuWboQolRYPXjt2jOC2b7yI1jl1eOiFw8hSCg8N5HDpGXMQkJsnUTbL6srlMlcT5s1kiOKsYkC0KtYcDgajInoqMZONlCSZ6LU7PAw88QTc5k8DtVQFMsGgMXQljJVxSj9JOeN1SdZAHO7vtiH9i83IbNtDZjAuDHu6LiN8s+jNVTNUI/U2gquvukK5rzzPHPLWYXBwBPfdvxmBYBTJpIE7f/R7BM0YolW1CFq8breCSPMo/duX48i9GYdRX8eAzcZz78Rx8ookZvF7BPFujus0BYPhc3kD9ihX2yrLKoyKRWeYnTTFjEbER/sWVmii9rNKdCnG2SefRjCVhHXRhcCsDrhRXnL4pkNyYyQNs/swii9tQ+a3ryK7cz8ZxNff/PBBbImYEyFeMZU/ksujU57B2qpjV2Dt2tUMHchcUS3+m97ciM9cfR6++63HGXmGEAlx160qHqZCFH96p3AEWYkCwwGeGAPIUcpq64I487hmtE+v5kelegUSbFntDPouoBS8RikQT079yhe7+fo4YRpmzGGAI0iJMJRdGRukkZKQ2/QCrDe2wZo3m16hHUYN3RNjcmdwGO577yO//zCcMYbBND5y6ysiLmTInyQBo5jAHylXpjyN5JoTj0N1VRWyPDzpAWLITjl5GX5x90uM+MhovjmqnxbDWWctxqpV7RRGC1u3D+GJLf0YkpcqPE/U1wWwah6P6vQQBZ5RRJVkXTK21rTtlTsHBsSvjikGFJxcr2mZKTkv+DanEq9yWfxUiPf3iTE4W1+Du2Urd5VkCHDxDNQ1wuFOeAZOE6sILkNRdE0kXncfe+wiXVQxAb/8RHw4iaeeeoORXQaxSC1q62vx19ecgI1nL1VE8WMoLFvajDkLpuHffrUXSeJ5iOHzMzsHEWakWcNwMUopFAmkMAQoBW3TgFYutFMxoL2lZThWFctIFOafLfydEtQ9m+btIOtCr2xrkG98pFH+WBW7J0kWUWNlnC5KgfU/l4K862trbfPmkak5flv0z7fcgy2v7qYhpOiHY1THIJYsacHp6xcgw7OJYj4BS7h14uIGrNw5gid2JjBM7b7j7WHctbMPp82txQ1rZyOmmCCu0YzRIPKVE3YqvBcvnt03valplFdjQk4JT+nUeEuu3H9FmwxV7X6bGus3aJoVDNXBQR+UOMGkBAVDYXWyFIEt0I0d2B9HfFSEi+8Z7SgsmqmW5loV7SniZSF5+GPR67Q1R1Dgu26HT74qioHqBrxv0UZ4Oq1UweH3g1QJxvSljYvEFxwzv7uqqipHwyDtilgp6Z1Vks4GTYvSa1bE9U+W9LjJ+nSbwCwlgUUDnOdxWa2lbLGBWnqcaLSaxivMPRW7EsXwWJ52S8X3nO5xgE6ZFyZFdKfyZICFfIDyyXuFUMREdYjvKYmn2AEZR6No0f4x9i7Tl/zIujUvzZrTORzg0VIBVVyVIWWiOV8tp9sEfxH5Sjqk76hTxRoyR9xeT28/Dadwg+d+WvMv/8NF+JdbL8bpGxYz5uJ9EO8SdvxpFG+8dYgGTrxQef3th8fwwr4R2ikbEZ5EL5odxZ2rG3HDknpQ5ukGPUPIpVIMfPtkTWUDxB0w/WbzC2su3PPevum9Pb1H3CtMJFJwn9gmAD9MmjhffPU7O3m+JxDZLSnM4LF35szpaJ3RiNdfj/PYa2E4aeJ7d+3AJ3lVtnh+g7rlePPgCP7zlX4M8G6iGLPQUmvhcnqBFY0xZGjZ5UJMw+XZppeegXdqPgN8pN+54JyzHtzxp12dmzZtbk0leWenld4foAycj7Uw4H/EBJksyYcnRdogvPLyVowlkjxaKBNLF8Y7A2K//8CI56Ho912G0YcSFm65eydiDdxZinkf7xcL1XUwawLIhgzEGe7vjaewqE6+QPHX4ZpkbCGdSvangsEhWbOkwSS22NXVdfdVV1z2zPGrVo3xbTEJlJl+mkCt4K0Yovt1rgnTdckna1MAKgfRsdALvP76m4z336CRk7c/XiQyPJLEvXe/hWSO129BnjGo4/JVqVFdg3igHkN2Awnnw513SHyRUeB+Gqe7Do3i4BiDM4lkRaKYGNbF+UXsa7Pq6vhp6ngJkB3vd93sbdl8ton25tQtr7wWZdjoWf8J0iCT1e4JIZUEVuyoGqPHlSpTFyTMGGUQdc999+P4E45TA8VohciMJcva0D3ajxAjvBUrG9HPi6ZtA3nQd5MhfCUfM7BsRhhN9UE8naShIyOWTY+hmsGYfCEmcQodAV98Fw6Rzqf5KKw5e3y6+eZb+u/7+c/eaW1p7Uhnci19AwOhTCZHgSpLw5E0ai4c2TMe+mQ1zT1vrhx39/LDiUWLFmDBMcfwQpQvXRjILFkynfcGwNoTGnHFuXOwalE93h3JYVecnCADVrRFcNupzdjQUYNW/s+mJQzTP9NRhWpeiYnxk+QW82NjiZEn+I7gJ7fffrt61XwEA2TgzTf/U/dPf/qDV+fPnx9qb21rzuXykWQiadEvU5bUH3efCPPR6CvhkslsrnRvSnAmtMkYaffmsiCC6WVKqHg9h927d2Pd2rVoaKjjDvKtMy9SuhY3Yk4nvzThVloMf/cOZ/G2XJ1X2VjdFsL62bXq0LOoOoiVtXy7TJFSFylcgVa/kM9mt/C9wy2tza0HBFVJsuyUiXoT4Rn79J27d13+xuvbVr/+xtsNe/a8Hx4YHDIz6bRZ4EWy3LTxikzkSWmssESfIXxWieCpNUqMkapYZcnVRQJzU/3vO4WQzMvSz59+6jrjppu+YsSi/KxOHdJkvIe0ELZ3KItXDyV42LJwbCMjRFp8iXc0VZo42jKH/6FqRy6T+Vp7e/svOaKU9JhSw2QFYQTbFyUSoyf1Dw4uGxqOd6ZTqRAPLxEeomz5ooThOFkhtyPqYKwO4KSQikfM1YGBEEQR5UJPbklkGOv8XohjRTtlvuIhp/GlGYtkfrizo72lraOz1rIkshE2+xjKSgQXZPQnbXl13GWhRJEsRbCuw1cHmZ25bO72jo6On3GOhqAAlYb7YI8qI3ISLYn6UCtVLEE4cRJQy4zGtbZWvIssxFy163UkF2Pi94+xXi1lSZwvc0YNXqjzsFsl86u6u7s38Ebn+lhV9WwyjC8cPPdY5oRM9ZNPmiwipJP2ZCab3kbhun3GjPZHSHzZkPlTNGIaxF9cTjLMnqGehflU/ovc03NCkWjMNBgXU3YmRmvysbeQTalLU+T7KAJP8YXrne3N7W9NRdhfPAM04iTM6unpOZkvsC4oOMW1NB0doVAwQHXhR0Xq3o/3KXx94jgHqVXP8/7v0fr6+q3cdX6qNXX6X8MATQIZITjX9PX1zcrlcm1WwGoTq8LIcS+Dp+6GhoaDJJrnx/9PR8WB/wLtrbfCCOK/dQAAAABJRU5ErkJggg==";

const AURORA_ARCH =
  "M314.8 565 L421.4 359 C435.4 332 456.1 292 512 292 C567.9 292 588.6 332 602.6 359 L750.9 645.5 A42.8 42.8 0 0 1 712.8 708 A42.8 42.8 0 0 1 674.8 684.9 L586.9 515 L557.1 517.3 L566.1 495.3 A9 9 0 0 0 570.4 483 L531.6 408.1 A20 20 0 0 0 512 394 A20 20 0 0 0 492.4 408.1 L405.5 576.1 A11 11 0 0 0 419.8 591.1 L414.8 611.1 L327.8 597 Z";
const AURORA_WAVE =
  "M291 611 L331 533.7 C310.3 573.7 346 622 411 595 C498 558.9 540 484 616 484 C654 484 676.5 501.9 691.1 530 L711.6 569.7 C687.3 522.7 612 561.1 540 616 C462 675.4 402 708 352 708 C304.7 708 279.1 683.3 279.9 649.7 C280.4 631.5 288.5 615.9 291 611 Z";

export function logoDefs() {
  return [
    `    <clipPath id="owrtClip"><rect x="0" y="0" width="24" height="24" rx="6"/></clipPath>`,
    `    <radialGradient id="auLeg" gradientUnits="userSpaceOnUse" cx="557" cy="302" r="426">`,
    `      <stop offset="0" stop-color="#25DE9C"/>`,
    `      <stop offset="0.35" stop-color="#0FCECE"/>`,
    `      <stop offset="0.6" stop-color="#1CB7F9"/>`,
    `      <stop offset="1" stop-color="#7146F1"/>`,
    `    </radialGradient>`,
    `    <radialGradient id="auCrown" gradientUnits="userSpaceOnUse" cx="359" cy="581" r="290">`,
    `      <stop offset="0" stop-color="#5E47EB"/>`,
    `      <stop offset="0.5" stop-color="#1CB7F9"/>`,
    `      <stop offset="1" stop-color="#0FCECE" stop-opacity="0"/>`,
    `    </radialGradient>`,
    `    <linearGradient id="auSweep" gradientUnits="userSpaceOnUse" x1="314" y1="666" x2="690" y2="500">`,
    `      <stop offset="0" stop-color="#14C1C6"/>`,
    `      <stop offset="0.44" stop-color="#25DE9C"/>`,
    `      <stop offset="1" stop-color="#5190FF"/>`,
    `    </linearGradient>`,
    `    <path id="auroraArch" d="${AURORA_ARCH}"/>`,
    `    <path id="auroraWave" d="${AURORA_WAVE}"/>`,
  ].join("\n");
}

// who: aurora | shadcn | bootstrap | config ; drawn on a 24-unit grid then scaled.
export function renderLogo(who, x, y, size, p) {
  const s = (size / 24).toFixed(4);
  const open = `    <g transform="translate(${x}, ${y}) scale(${s})">`;
  if (who === "aurora") {
    return [
      open,
      `      <rect x="0.5" y="0.5" width="23" height="23" rx="6" fill="${p.tileBg}" stroke="${p.tileBorder}"/>`,
      `      <g transform="translate(2.4, 2.2) scale(0.0369) translate(-261, -258)">`,
      `        <use href="#auroraArch" fill="url(#auLeg)"/>`,
      `        <use href="#auroraArch" fill="url(#auCrown)"/>`,
      `        <use href="#auroraWave" fill="url(#auSweep)"/>`,
      `      </g>`,
      `    </g>`,
    ].join("\n");
  }
  if (who === "shadcn") {
    return [
      open,
      `      <rect x="0.5" y="0.5" width="23" height="23" rx="6" fill="${p.shadcnTile}" stroke="${p.shadcnTileBorder}"/>`,
      `      <g transform="scale(0.024)">`,
      `        <path d="M244 625 590 279M461 638 677 420M669 642l90-90" fill="none" stroke="#ffffff" stroke-width="58" stroke-linecap="round"/>`,
      `      </g>`,
      `    </g>`,
    ].join("\n");
  }
  if (who === "config") {
    return [
      `    <g transform="translate(${x - size * 0.04}, ${y - size * 0.04})">`,
      `      <image href="${AURORA_CONFIG_ICON}" width="${(size * 1.08).toFixed(1)}" height="${(size * 1.08).toFixed(1)}" preserveAspectRatio="xMidYMid meet"/>`,
      `    </g>`,
    ].join("\n");
  }
  // Official OpenWrt logo (luci-theme-bootstrap/htdocs/luci-static/bootstrap/logo.svg)
  return [
    open,
    `      <g clip-path="url(#owrtClip)">`,
    `        <g transform="scale(0.24) translate(9, 1)">`,
    `          <path d="m -9 -1h100v100h-100z" fill="#00B5E2"/>`,
    `          <path d="m40.5 50.8a6.6 6.6 0 1 0 0 13.2 6.6 6.6 0 0 0 0-13.2m-40.5-33.9 7 6.8a47.5 47.5 0 0 1 67.2 0l7-6.8a57.2 57.2 0 0 0-81.2 0" fill="#fff"/>`,
    `          <path d="m12.5 29.2 6.8 7a30 30 0 0 1 42.6 0l6.8-7a39.7 39.7 0 0 0-56.3 0" fill="#fff"/>`,
    `          <path d="m24.8 41.6 6.8 6.9a12.6 12.6 0 0 1 18 0l6.8-6.9a22.3 22.3 0 0 0-31.6 0" fill="#fff"/>`,
    `          <path d="m64.9 39.7a30.2 30.2 0 1 1-48.7 0l-6.9-7a39.9 39.9 0 1 0 62.5 0z" fill="#002B49"/>`,
    `        </g>`,
    `      </g>`,
    `      <rect x="0.5" y="0.5" width="23" height="23" rx="5.5" fill="none" stroke="${p.owrtBorder}" stroke-width="0.9"/>`,
    `    </g>`,
  ].join("\n");
}

// ---- Hero emblems (original sculpted lightning / feather) -------------------
export function emblemDefs(kind) {
  const rim =
    kind === "bolt"
      ? ["#fbbf24", "#38bdf8"]
      : ["#34d399", "#38bdf8"];
  const common = [
    `    <linearGradient id="emblemBg" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `      <stop offset="0%" stop-color="#1e293b"/>`,
    `      <stop offset="100%" stop-color="#0f172a"/>`,
    `    </linearGradient>`,
    `    <linearGradient id="emblemRim" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `      <stop offset="0%" stop-color="${rim[0]}" stop-opacity="0.7"/>`,
    `      <stop offset="50%" stop-color="${rim[1]}" stop-opacity="0.35"/>`,
    `      <stop offset="100%" stop-color="#1e293b" stop-opacity="0.8"/>`,
    `    </linearGradient>`,
  ];
  if (kind === "bolt") {
    return [
      ...common,
      `    <radialGradient id="emblemHalo" cx="50%" cy="50%" r="50%">`,
      `      <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.45"/>`,
      `      <stop offset="100%" stop-color="#f59e0b" stop-opacity="0"/>`,
      `    </radialGradient>`,
      `    <linearGradient id="boltGold" x1="0%" y1="0%" x2="100%" y2="100%">`,
      `      <stop offset="0%" stop-color="#fde047"/>`,
      `      <stop offset="55%" stop-color="#fbbf24"/>`,
      `      <stop offset="100%" stop-color="#ea580c"/>`,
      `    </linearGradient>`,
    ].join("\n");
  }
  return [
    ...common,
    `    <radialGradient id="emblemHalo" cx="50%" cy="50%" r="50%">`,
    `      <stop offset="0%" stop-color="#10b981" stop-opacity="0.42"/>`,
    `      <stop offset="100%" stop-color="#10b981" stop-opacity="0"/>`,
    `    </radialGradient>`,
    `    <linearGradient id="featherGrad" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `      <stop offset="0%" stop-color="#6ee7b7"/>`,
    `      <stop offset="100%" stop-color="#38bdf8"/>`,
    `    </linearGradient>`,
  ].join("\n");
}

export function renderEmblem(kind, x, y) {
  const glyph =
    kind === "bolt"
      ? [
          `    <path d="M24.6 7.8L12.2 23.6h8.5l-1.9 12.6 13.0-16.2h-8.4l1.2-12.2z" fill="url(#boltGold)"/>`,
          `    <path d="M24.6 7.8L12.2 23.6h8.5l1.1-5.4 2.8-10.4z" fill="#fef08a" fill-opacity="0.55"/>`,
        ]
      : [
          `    <path d="M31.8 11.2a6.8 6.8 0 0 0-9.6 0L13 20.4V29h8.6l9.2-9.2a6.8 6.8 0 0 0 1-8.6z" fill="url(#featherGrad)" fill-opacity="0.24" stroke="url(#featherGrad)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
          `    <path d="M11 31l17-17M20.5 24.5h6.8" fill="none" stroke="#a7f3d0" stroke-width="1.8" stroke-linecap="round"/>`,
        ];
  return [
    `  <g transform="translate(${x}, ${y})">`,
    `    <rect x="0" y="2" width="44" height="44" rx="12" fill="rgba(15, 23, 42, 0.18)"/>`,
    `    <rect x="0" y="0" width="44" height="44" rx="12" fill="url(#emblemBg)" stroke="url(#emblemRim)" stroke-width="1"/>`,
    `    <circle class="halo" cx="22" cy="21" r="17" fill="url(#emblemHalo)"/>`,
    ...glyph,
    `  </g>`,
  ].join("\n");
}

// ---- Canvas, tabs & shared CSS ---------------------------------------------
export function canvasDefs(W, H, p) {
  return [
    `    <clipPath id="canvasClip"><rect x="0" y="0" width="${W}" height="${H}" rx="16"/></clipPath>`,
    `    <linearGradient id="auroraGrad" x1="0%" y1="0%" x2="100%" y2="0%">`,
    `      <stop offset="0%" stop-color="#25DE9C"/>`,
    `      <stop offset="38%" stop-color="#0FCECE"/>`,
    `      <stop offset="72%" stop-color="#1CB7F9"/>`,
    `      <stop offset="100%" stop-color="#516BFC"/>`,
    `    </linearGradient>`,
    `    <linearGradient id="shimmerGrad" x1="0%" y1="0%" x2="100%" y2="0%">`,
    `      <stop offset="0%" stop-color="#ffffff" stop-opacity="0"/>`,
    `      <stop offset="50%" stop-color="#ffffff" stop-opacity="0.75"/>`,
    `      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>`,
    `    </linearGradient>`,
    `    <linearGradient id="heroGrad" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `      <stop offset="0%" stop-color="${p.heroA}"/>`,
    `      <stop offset="55%" stop-color="${p.heroB}"/>`,
    `      <stop offset="100%" stop-color="${p.heroC}"/>`,
    `    </linearGradient>`,
    `    <radialGradient id="glowA" cx="50%" cy="50%" r="50%">`,
    `      <stop offset="0%" stop-color="${p.glowA}"/>`,
    `      <stop offset="100%" stop-color="${p.glowA}" stop-opacity="0"/>`,
    `    </radialGradient>`,
    `    <radialGradient id="glowB" cx="50%" cy="50%" r="50%">`,
    `      <stop offset="0%" stop-color="${p.glowB}"/>`,
    `      <stop offset="100%" stop-color="${p.glowB}" stop-opacity="0"/>`,
    `    </radialGradient>`,
    `    <radialGradient id="glowC" cx="50%" cy="50%" r="50%">`,
    `      <stop offset="0%" stop-color="${p.glowC}"/>`,
    `      <stop offset="100%" stop-color="${p.glowC}" stop-opacity="0"/>`,
    `    </radialGradient>`,
    `    <pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse">`,
    `      <circle cx="1.5" cy="1.5" r="0.9" fill="${p.dot}"/>`,
    `    </pattern>`,
    `    <linearGradient id="dotFade" x1="0%" y1="0%" x2="0%" y2="100%">`,
    `      <stop offset="0%" stop-color="#fff" stop-opacity="0.9"/>`,
    `      <stop offset="100%" stop-color="#fff" stop-opacity="0"/>`,
    `    </linearGradient>`,
    `    <mask id="dotMask"><rect width="${W}" height="120" fill="url(#dotFade)"/></mask>`,
    `    <pattern id="ghostHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">`,
    `      <line x1="0" y1="0" x2="0" y2="6" stroke="${p.ghostHatch}" stroke-width="2"/>`,
    `    </pattern>`,
    `    <filter id="barGlow" x="-20%" y="-150%" width="140%" height="400%">`,
    `      <feGaussianBlur stdDeviation="5"/>`,
    `    </filter>`,
  ].join("\n");
}

export function renderBackdrop(W, H, p) {
  return [
    `    <rect width="${W}" height="${H}" fill="${p.bg}"/>`,
    `    <ellipse class="drift-a" cx="120" cy="10" rx="300" ry="130" fill="url(#glowA)"/>`,
    `    <ellipse class="drift-b" cx="460" cy="-10" rx="280" ry="110" fill="url(#glowB)"/>`,
    `    <ellipse class="drift-c" cx="780" cy="20" rx="260" ry="120" fill="url(#glowC)"/>`,
    `    <rect width="${W}" height="120" fill="url(#dots)" mask="url(#dotMask)"/>`,
  ].join("\n");
}

// Raised content sheet behind the charts (white card on tinted canvas in light mode).
export function renderSheet(x, y, w, h, p) {
  return [
    `    <rect x="${x}" y="${y + 2}" width="${w}" height="${h}" rx="12" fill="${p.panelShadow}"/>`,
    `    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${p.panel}" stroke="${p.panelBorder}"/>`,
  ].join("\n");
}

// Segmented tab control; the pill slides between tabs every SLOT_LEN seconds
// and carries a progress hairline that fills while the tab is on screen.
export function renderTabs({ x, y, tabW, labels, p }) {
  const h = 34;
  const inset = 4;
  const w = tabW * labels.length + inset * 2;
  const pillX = x + inset;
  const svg = [
    `  <g>`,
    `    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${p.tabBg}" stroke="${p.tabBorder}"/>`,
    `    <g class="pill">`,
    `      <rect x="${pillX}" y="${y + inset + 1}" width="${tabW}" height="${h - inset * 2}" rx="7" fill="${p.pillShadow}"/>`,
    `      <rect x="${pillX}" y="${y + inset}" width="${tabW}" height="${h - inset * 2}" rx="7" fill="${p.pillBg}" stroke="${p.pillBorder}"/>`,
    `      <rect class="prog" x="${pillX + 14}" y="${y + h - inset - 3}" width="${tabW - 28}" height="1.5" rx="0.75" fill="url(#auroraGrad)"/>`,
    `    </g>`,
    ...labels.map(
      (label, i) =>
        `    <text class="tab" x="${pillX + tabW * i + tabW / 2}" y="${y + 21}" text-anchor="middle">${esc(label)}</text>`,
    ),
    `  </g>`,
  ].join("\n");
  const active = (i) =>
    `    <text class="tab tab-on" x="${pillX + tabW * i + tabW / 2}" y="${y + 21}" text-anchor="middle">${esc(labels[i])}</text>`;
  return { svg, active, shift: tabW };
}

export function baseStyle(p, { pillShift, shimmerTravel = 520 }) {
  const pct = (sec) => `${((sec / CYCLE) * 100).toFixed(2)}%`;
  const s1 = SLOT_LEN;
  const s2 = SLOT_LEN * 2;
  const slide = 0.45;
  return [
    `  <style>`,
    `    text { font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif; font-variant-numeric: tabular-nums; }`,
    `    .mono { font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "PingFang SC", "Microsoft YaHei", monospace; }`,
    `    .h-title { font-size: 19px; font-weight: 700; fill: ${p.text}; letter-spacing: -0.02em; }`,
    `    .h-sub { font-size: 12.5px; fill: ${p.muted}; }`,
    `    .tab { font-size: 11.5px; font-weight: 600; fill: ${p.muted}; }`,
    `    .tab-on { fill: ${p.text}; }`,
    `    .c-title { font-size: 13.5px; font-weight: 700; fill: ${p.text}; }`,
    `    .c-hint { font-size: 12px; fill: ${p.muted}; }`,
    `    .name { font-size: 13px; font-weight: 600; fill: ${p.text}; }`,
    `    .name-base { font-size: 13px; font-weight: 500; fill: ${p.muted}; }`,
    `    .ver { font-size: 10.5px; fill: ${p.faint}; }`,
    `    .pkg { font-size: 12.5px; font-weight: 600; fill: ${p.text}; }`,
    `    .val { font-size: 13px; font-weight: 700; fill: ${p.text}; }`,
    `    .val-base { font-size: 13px; font-weight: 500; fill: ${p.muted}; }`,
    `    .slower { font-size: 12px; font-weight: 500; fill: ${p.faint}; }`,
    `    .win { font-size: 12px; font-weight: 700; fill: ${p.win}; }`,
    `    .ghost-val { font-size: 10.5px; fill: ${p.faint}; }`,
    `    .foot { font-size: 11px; fill: ${p.faint}; }`,
    `    .hero-num { font-size: 46px; font-weight: 800; letter-spacing: -0.045em; }`,
    `    .hero-lbl { font-size: 12.5px; font-weight: 600; fill: ${p.muted}; }`,
    `    .hero { transform-box: fill-box; transform-origin: 100% 100%; animation: rise ${CYCLE}s cubic-bezier(0.22, 1, 0.36, 1) infinite both; }`,
    `    @keyframes rise { 0%, ${pct(0.35)} { opacity: 0; transform: translateY(8px) scale(0.92); } ${pct(1.05)}, 100% { opacity: 1; transform: translateY(0px) scale(1); } }`,
    // Motion (absolute timings so entry stays snappy regardless of SLOT_LEN)
    `    .slot { animation: slot ${CYCLE}s linear infinite both; }`,
    `    .bar { transform-box: fill-box; transform-origin: 0% 50%; animation: grow ${CYCLE}s cubic-bezier(0.22, 1, 0.36, 1) infinite both; }`,
    `    .pop { animation: pop ${CYCLE}s ease-out infinite both; }`,
    `    .shimmer { animation: shimmer ${CYCLE}s ease-in-out infinite both; }`,
    `    .pill { animation: pill ${CYCLE}s cubic-bezier(0.65, 0, 0.35, 1) infinite both; }`,
    `    .prog { transform-box: fill-box; transform-origin: 0% 50%; animation: prog ${SLOT_LEN}s linear infinite both; }`,
    `    .halo { animation: halo 2.4s ease-in-out infinite; }`,
    `    .spark { transform-box: fill-box; transform-origin: 50% 50%; animation: spark 1.6s ease-in-out infinite; }`,
    `    .drift-a { animation: drift-a 16s ease-in-out infinite alternate; }`,
    `    .drift-b { animation: drift-b 19s ease-in-out infinite alternate; }`,
    `    .drift-c { animation: drift-c 22s ease-in-out infinite alternate; }`,
    `    @keyframes slot { 0% { opacity: 0; } ${pct(0.35)} { opacity: 1; } ${pct(s1 - 0.35)} { opacity: 1; } ${pct(s1)} { opacity: 0; } 100% { opacity: 0; } }`,
    `    @keyframes grow { 0% { transform: scaleX(0); } ${pct(0.85)} { transform: scaleX(1); } 100% { transform: scaleX(1); } }`,
    `    @keyframes pop { 0%, ${pct(0.55)} { opacity: 0; } ${pct(0.95)}, 100% { opacity: 1; } }`,
    `    @keyframes shimmer { 0%, ${pct(1.1)} { transform: translateX(-90px); opacity: 0; } ${pct(1.25)} { opacity: 1; } ${pct(2.6)} { transform: translateX(${shimmerTravel}px); opacity: 1; } ${pct(2.75)}, 100% { transform: translateX(${shimmerTravel}px); opacity: 0; } }`,
    `    @keyframes pill { 0%, ${pct(s1 - slide)} { transform: translateX(0px); } ${pct(s1)}, ${pct(s2 - slide)} { transform: translateX(${pillShift}px); } ${pct(s2)}, ${pct(CYCLE - slide)} { transform: translateX(${pillShift * 2}px); } 100% { transform: translateX(0px); } }`,
    `    @keyframes prog { from { transform: scaleX(0); } to { transform: scaleX(1); } }`,
    `    @keyframes halo { 0%, 100% { opacity: 0.55; } 50% { opacity: 1; } }`,
    `    @keyframes spark { 0%, 100% { transform: scale(1); opacity: 0.85; } 50% { transform: scale(1.25); opacity: 1; } }`,
    `    @keyframes drift-a { from { transform: translate(0px, 0px); } to { transform: translate(70px, 14px); } }`,
    `    @keyframes drift-b { from { transform: translate(0px, 0px); } to { transform: translate(-60px, 18px); } }`,
    `    @keyframes drift-c { from { transform: translate(0px, 0px); } to { transform: translate(-80px, 10px); } }`,
    `    @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }`,
    `  </style>`,
  ].join("\n");
}

export function writeVariants(prefix, render) {
  mkdirSync(assetDir, { recursive: true });
  for (const lang of ["en", "zh"]) {
    for (const mode of ["light", "dark"]) {
      const file = resolve(assetDir, `${prefix}-${lang}-${mode}.svg`);
      const svg = render(lang, mode);
      writeFileSync(file, svg, "utf8");
      console.log(
        `Wrote ${file} (${(Buffer.byteLength(svg) / 1024).toFixed(1)} KB)`,
      );
    }
  }
}
