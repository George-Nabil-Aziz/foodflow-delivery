import { ok } from '../../shared/http/envelope.js';
import * as service from './reports.service.js';

/** CSV goes out as a download; the file name says what and when. */
function sendCsv(res, name, csv) {
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${name}.csv"`,
    'Cache-Control': 'no-store',
  });
  // A byte-order mark, so spreadsheet programs read Arabic names as UTF-8.
  res.send(`﻿${csv}`);
}

/* ------------------------------------------------------------------ admin */

export async function platform(req, res) {
  res.json(ok(await service.platformReport(req.validated.query), { requestId: req.id }));
}

export async function platformExport(req, res) {
  const q = req.validated.query;
  sendCsv(res, `foodflow-${q.section}-${q.from}-to-${q.to}`, await service.platformCsv(q));
}

/* ------------------------------------------------------------- restaurant */

/** The restaurant comes from the token: an owner reads only their own statement. */
export async function statement(req, res) {
  res.json(ok(await service.restaurantStatement(req.restaurant.id, req.validated.query), { requestId: req.id }));
}

export async function statementExport(req, res) {
  const q = req.validated.query;
  sendCsv(res, `statement-${q.from}-to-${q.to}`, await service.statementCsv(req.restaurant.id, q));
}
