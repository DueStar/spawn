'use strict'
/** madeWorker.cjs — the worker thread electron/madeScan.cjs reads transcripts in, never the main process */
const { parentPort } = require('worker_threads')
const { scan } = require('./madeScan.cjs')

parentPort.on('message', ({ id, args }) => {
  try { parentPort.postMessage({ id, ok: true, list: scan(args) }) } catch (e) { parentPort.postMessage({ id, ok: false, error: String(e && e.message) }) }
})
