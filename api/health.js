import { handle } from "../src/app.js";
const run = (request) => handle(request, process.env);
export const GET = run;
export const OPTIONS = run;
