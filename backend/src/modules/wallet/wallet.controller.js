import { ok } from '../../shared/http/envelope.js';
import * as service from './wallet.service.js';

/** Every route reads the caller's own wallet: no route accepts a user id. */
export async function getSummary(req, res) {
  res.json(ok(await service.getSummary(req.user.id), { requestId: req.id }));
}

export async function listEntries(req, res) {
  const { data, meta } = await service.listEntries(req.user.id, req.validated.query);
  res.json(ok(data, { requestId: req.id, ...meta }));
}

export async function listPointsEntries(req, res) {
  const { data, meta } = await service.listPointsEntries(req.user.id, req.validated.query);
  res.json(ok(data, { requestId: req.id, ...meta }));
}

export async function redeem(req, res) {
  res.json(ok(await service.redeemPoints(req.user.id, req.validated.body.points), { requestId: req.id }));
}
