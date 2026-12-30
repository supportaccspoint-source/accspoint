// Netlify function: every request is handled by the Express app (see /serverless.js).
// Netlify's classic function loader looks for an exported `handler` property.
const handler = require('../../serverless');
exports.handler = handler;
