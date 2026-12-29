// Entrypoint for Phusion Passenger / shared server Node.js runner.
// Loads the compiled Express server directly so indirect require() boots cleanly.
"use strict";

require("./dist/server.js");
