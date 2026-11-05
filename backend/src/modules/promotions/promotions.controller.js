import { ok } from '../../shared/http/envelope.js';
import { withTransaction } from '../../shared/db/transaction.js';
import * as service from './promotions.service.js';

/** The restaurant comes from the token (`req.restaurant`), never from the
 *  request: an owner can only ever see and change their own promotions. */
export async function list(req, res) {
  const { data, meta } = await service.listForOwner(req.restaurant.id, req.validated.query);
  res.json(ok(data, { requestId: req.id, ...meta }));
}

export async function get(req, res) {
  res.json(ok(await service.getForOwner(req.restaurant.id, req.validated.params.id), { requestId: req.id }));
}

export async function create(req, res) {
  const created = await withTransaction((trx) => service.createForOwner(req.restaurant.id, req.validated.body, trx));
  res.status(201).json(ok(created, { requestId: req.id }));
}

export async function update(req, res) {
  const { id } = req.validated.params;
  res.json(ok(await withTransaction((trx) => service.updateForOwner(req.restaurant.id, id, req.validated.body, trx)), { requestId: req.id }));
}

export async function setActive(req, res) {
  const { id } = req.validated.params;
  const updated = await withTransaction(
    (trx) => service.setActiveForOwner(req.restaurant.id, id, req.validated.body.isActive, trx),
  );
  res.json(ok(updated, { requestId: req.id }));
}
