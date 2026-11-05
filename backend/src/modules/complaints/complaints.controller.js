import { ok } from '../../shared/http/envelope.js';
import * as service from './complaints.service.js';

/* -------------------------------------------------------------- customer */

export async function open(req, res) {
  res.status(201).json(ok(await service.open(req.user.id, req.validated.body), { requestId: req.id }));
}

export async function listMine(req, res) {
  const { data, meta } = await service.listMine(req.user.id, req.validated.query);
  res.json(ok(data, { requestId: req.id, ...meta }));
}

export async function getMine(req, res) {
  res.json(ok(await service.getMine(req.user.id, req.validated.params.id), { requestId: req.id }));
}

/* ------------------------------------------------------------ restaurant */

/** Read-only, and the restaurant comes from the token, never the request. */
export async function listForRestaurant(req, res) {
  const { data, meta } = await service.listForRestaurant(req.restaurant.id, req.validated.query);
  res.json(ok(data, { requestId: req.id, ...meta }));
}

export async function getForRestaurant(req, res) {
  res.json(ok(await service.getForRestaurant(req.restaurant.id, req.validated.params.id), { requestId: req.id }));
}
