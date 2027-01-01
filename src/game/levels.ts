/** What the page says about each level. The level itself (map, purse, waves) is data in blood/levels.blood. */
export interface LevelText {
  title: string;
  /** The one idea this level adds. */
  brief: string;
  /** Orders worth trying, as they would be typed or said. */
  try: string[];
}

export const LEVEL_TEXT: LevelText[] = [
  {
    title: "First watch",
    brief: "Tell your hero where to build. Pads have names and numbers. Three enemies through and the base is lost.",
    try: ["build a tower at Alpha", "upgrade tower 1", "build where the enemies are"],
  },
  {
    title: "The right tool",
    brief: "Say which tower. Arrows are cheap and quick, a cannon hits a whole crowd, frost slows the runners down.",
    try: ["build a cannon at Bravo", "frost tower at Charlie", "what's next?"],
  },
  {
    title: "Stand your ground",
    brief: "The hero fights too. Send it somewhere, name its target, and use blast and rally when they count.",
    try: ["go to Charlie", "attack the strongest", "blast", "rally the towers"],
  },
  {
    title: "Orders that wait",
    brief: "Give orders ahead of time and the hero picks the moment itself.",
    try: ["blast when 3 enemies are close", "upgrade tower 1 when you can", "rally when the boss appears"],
  },
  {
    title: "The siege",
    brief: "Everything at once: eight waves and two bosses. Plan ahead and talk fast.",
    try: ["cannon at Delta when you can", "call the next wave", "choose the first"],
  },
];
