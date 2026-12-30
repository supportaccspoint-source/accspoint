'use strict';
// Single serverless entry point shared by Vercel (api/index.js) and Netlify (netlify/functions/index.js).
// The Express app is created lazily on the first request, so a cold-start failure (e.g. a bad
// DATABASE_URL) is reported for that request instead of crashing the function at import time.
const serverless = require('serverless-http');
const { getApp } = require('./server');

let netlifyHandler = null;

// Netlify calls handler(event, context); Vercel calls handler(req, res) with Node-style objects.
function isNetlifyEvent(first) {
  return !!(first && typeof first === 'object' && typeof first.httpMethod === 'string' && first.headers);
}

function handleVercel(app, req, res) {
  return new Promise((resolve, reject) => {
    res.on('finish', resolve);
    res.on('error', reject);
    res.on('close', resolve);
    app(req, res);
  });
}

module.exports = async function handler(...args) {
  const app = await getApp();
  if (isNetlifyEvent(args[0])) {
    if (!netlifyHandler) netlifyHandler = serverless(app);
    return netlifyHandler(args[0], args[1]);
  }
  return handleVercel(app, args[0], args[1]);
};
