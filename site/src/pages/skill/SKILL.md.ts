// /skill/SKILL.md: the guide for AI agents, straight from skills/tide/, so
// an agent or a person can get it without installing anything.
import guide from "../../../../skills/tide/SKILL.md?raw";
import { plainText } from "../../llms";

export const GET = () => plainText(guide);
