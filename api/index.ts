import { handleRequest } from "../server/app.js";

// One bundled Vercel Function handles every /api route. vercel.json rewrites
// all /api/* requests to this single fetch handler.
export default {
  fetch(request: Request) {
    return handleRequest(request);
  },
};
