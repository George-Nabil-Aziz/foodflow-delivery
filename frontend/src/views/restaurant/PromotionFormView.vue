<script setup>
import { computed, onMounted, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { restaurantApi } from '../../services/api.js';
import { useUiStore } from '../../stores/ui.store.js';
import { PROMOTION_KIND_LABEL } from '../../utils/promotions.js';
import { t } from '../../i18n/index.js';
import AppSpinner from '../../components/shared/AppSpinner.vue';
import AppButton from '../../components/shared/AppButton.vue';
import EmptyState from '../../components/shared/EmptyState.vue';

/**
 * "New promotion" and "Edit promotion" (spec-22). The kind decides which
 * fields show; the server re-checks everything, including that the chosen
 * items and categories are this restaurant's own.
 */
const props = defineProps({ id: { type: String, default: null } });

const router = useRouter();
const ui = useUiStore();
const isEdit = computed(() => Boolean(props.id));
const loading = ref(true);
const missing = ref(false);
const saving = ref(false);
const errors = ref({});
const items = ref([]);
const categories = ref([]);

const form = ref({
  name: '', description: '', kind: 'PERCENT', value: '', maxDiscountAmount: '', minSubtotal: '',
  foodItemIds: [], categoryIds: [], buyItemId: '', buyQuantity: 1, freeQuantity: 1,
  startsAt: '', endsAt: '', isActive: true,
});

const isBxgy = computed(() => form.value.kind === 'BUY_X_GET_Y');
// On edit, "Active" is switched through its own endpoint, which refuses to
// switch back on a promotion FoodFlow turned off (BR-PR9); the PUT ignores it.
const loaded = ref({ isActive: true, disabledByAdmin: false, disabledReason: null });
/**
 * The datetime-local control wants local time without a zone; saving reads it
 * back as local time, so the two must match or every save shifts the window.
 */
function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

onMounted(async () => {
  try {
    const [itemRes, categoryRes] = await Promise.all([restaurantApi.items({ limit: 100 }), restaurantApi.categories()]);
    items.value = itemRes.data;
    categories.value = categoryRes.data;
    if (isEdit.value) {
      const p = (await restaurantApi.promotion(props.id)).data;
      form.value = {
        name: p.name, description: p.description ?? '', kind: p.kind, value: p.value ?? '',
        maxDiscountAmount: p.maxDiscountAmount ?? '', minSubtotal: p.minSubtotal ?? '',
        foodItemIds: [...p.foodItemIds], categoryIds: [...p.categoryIds], buyItemId: p.buyItemId ?? '',
        buyQuantity: p.buyQuantity ?? 1, freeQuantity: p.freeQuantity ?? 1,
        startsAt: toLocalInput(p.startsAt), endsAt: toLocalInput(p.endsAt), isActive: p.isActive,
      };
      loaded.value = { isActive: p.isActive, disabledByAdmin: p.disabledByAdmin === true, disabledReason: p.disabledReason ?? null };
    }
  } catch (err) {
    if (err.status === 404) missing.value = true;
    else ui.toastError(err.message);
  } finally {
    loading.value = false;
  }
});

// The fields that show their own error under the input.
const SHOWN_FIELDS = [
  'name', 'value', 'maxDiscountAmount', 'foodItemIds', 'categoryIds', 'buyItemId', 'buyQuantity',
  'freeQuantity', 'minSubtotal', 'startsAt', 'endsAt',
];

/** Only the fields the chosen kind uses are sent; the server refuses the rest. */
function payload() {
  const f = form.value;
  const body = { name: f.name, kind: f.kind, isActive: f.isActive };
  if (f.description) body.description = f.description;
  if (f.minSubtotal !== '') body.minSubtotal = String(f.minSubtotal);
  if (f.startsAt) body.startsAt = new Date(f.startsAt).toISOString();
  if (f.endsAt) body.endsAt = new Date(f.endsAt).toISOString();
  if (isBxgy.value) {
    Object.assign(body, { buyItemId: f.buyItemId || null, buyQuantity: Number(f.buyQuantity), freeQuantity: Number(f.freeQuantity) });
  } else {
    body.value = String(f.value);
    body.foodItemIds = f.foodItemIds;
    body.categoryIds = f.categoryIds;
    if (f.kind === 'PERCENT' && f.maxDiscountAmount !== '') body.maxDiscountAmount = String(f.maxDiscountAmount);
  }
  return body;
}

async function save() {
  errors.value = {};
  if (form.value.name.trim().length < 3) {
    errors.value = { name: t('Name must be at least 3 characters') };
    return;
  }
  saving.value = true;
  try {
    if (isEdit.value) {
      await restaurantApi.updatePromotion(props.id, payload());
      if (form.value.isActive !== loaded.value.isActive) {
        await restaurantApi.setPromotionActive(props.id, form.value.isActive);
      }
    } else {
      await restaurantApi.createPromotion(payload());
    }
    ui.toastSuccess(isEdit.value ? t('Promotion updated') : t('Promotion created'));
    router.push({ name: 'restaurant-promotions' });
  } catch (err) {
    if (err.status === 422 && err.details?.length) {
      errors.value = Object.fromEntries(err.details.map((d) => [d.field, d.issue]));
      // A field this form has no place for would otherwise fail silently.
      const unshown = err.details.find((d) => !SHOWN_FIELDS.includes(d.field));
      if (unshown) ui.toastError(unshown.issue);
    } else {
      ui.toastError(err.details?.[0]?.issue ?? err.message);
    }
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="max-w-2xl">
    <h1 class="text-xl font-semibold text-slate-900">{{ isEdit ? t('Edit promotion') : t('New promotion') }}</h1>

    <AppSpinner v-if="loading" class="mt-4" label="Loading" />
    <EmptyState v-else-if="missing" class="mt-4" title="Promotion not found" message="It may belong to another restaurant." />

    <form v-else class="card mt-4 space-y-4 p-4" novalidate @submit.prevent="save">
      <div>
        <label for="promo-name" class="field-label">{{ t('Name') }}</label>
        <input id="promo-name" v-model="form.name" class="field-input" maxlength="80" required>
        <p v-if="errors.name" class="mt-1 text-sm text-rose-700" role="alert">{{ errors.name }}</p>
      </div>
      <div>
        <label for="promo-description" class="field-label">{{ t('Description (optional)') }}</label>
        <input id="promo-description" v-model="form.description" class="field-input" maxlength="300">
      </div>
      <div>
        <label for="promo-kind" class="field-label">{{ t('Type') }}</label>
        <select id="promo-kind" v-model="form.kind" class="field-input">
          <option v-for="(label, kind) in PROMOTION_KIND_LABEL" :key="kind" :value="kind">{{ t(label) }}</option>
        </select>
      </div>

      <template v-if="!isBxgy">
        <div>
          <label for="promo-value" class="field-label">
            {{ form.kind === 'PERCENT' ? t('Percentage off') : t('Amount off (EGP)') }}
          </label>
          <input id="promo-value" v-model="form.value" type="number" min="0.01" step="0.01" class="field-input">
          <p v-if="errors.value" class="mt-1 text-sm text-rose-700" role="alert">{{ errors.value }}</p>
        </div>
        <div v-if="form.kind === 'PERCENT'">
          <label for="promo-cap" class="field-label">{{ t('Maximum discount (EGP, optional)') }}</label>
          <input id="promo-cap" v-model="form.maxDiscountAmount" type="number" min="0.01" step="0.01" class="field-input">
          <p v-if="errors.maxDiscountAmount" class="mt-1 text-sm text-rose-700" role="alert">{{ errors.maxDiscountAmount }}</p>
        </div>
        <fieldset>
          <legend class="field-label">{{ t('Applies to (leave empty for the whole order)') }}</legend>
          <p class="text-xs text-slate-600">{{ t('Categories') }}</p>
          <label v-for="c in categories" :key="c.id" class="me-4 inline-flex items-center gap-1 text-sm">
            <input v-model="form.categoryIds" type="checkbox" :value="c.id"> {{ c.name }}
          </label>
          <p class="mt-2 text-xs text-slate-600">{{ t('Items') }}</p>
          <label v-for="i in items" :key="i.id" class="me-4 inline-flex items-center gap-1 text-sm">
            <input v-model="form.foodItemIds" type="checkbox" :value="i.id"> {{ i.name }}
          </label>
          <p v-if="errors.foodItemIds || errors.categoryIds" class="mt-1 text-sm text-rose-700" role="alert">{{ errors.foodItemIds ?? errors.categoryIds }}</p>
        </fieldset>
      </template>

      <template v-else>
        <div>
          <label for="promo-item" class="field-label">{{ t('Item') }}</label>
          <select id="promo-item" v-model="form.buyItemId" class="field-input">
            <option value="">{{ t('Choose an item') }}</option>
            <option v-for="i in items" :key="i.id" :value="i.id">{{ i.name }}</option>
          </select>
          <p v-if="errors.buyItemId" class="mt-1 text-sm text-rose-700" role="alert">{{ errors.buyItemId }}</p>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label for="promo-buy" class="field-label">{{ t('Buy') }}</label>
            <input id="promo-buy" v-model="form.buyQuantity" type="number" min="1" max="20" class="field-input">
            <p v-if="errors.buyQuantity" class="mt-1 text-sm text-rose-700" role="alert">{{ errors.buyQuantity }}</p>
          </div>
          <div>
            <label for="promo-free" class="field-label">{{ t('Get free') }}</label>
            <input id="promo-free" v-model="form.freeQuantity" type="number" min="1" max="20" class="field-input">
            <p v-if="errors.freeQuantity" class="mt-1 text-sm text-rose-700" role="alert">{{ errors.freeQuantity }}</p>
          </div>
        </div>
      </template>

      <div>
        <label for="promo-min" class="field-label">{{ t('Minimum order (EGP, optional)') }}</label>
        <input id="promo-min" v-model="form.minSubtotal" type="number" min="0" step="0.01" class="field-input">
        <p v-if="errors.minSubtotal" class="mt-1 text-sm text-rose-700" role="alert">{{ errors.minSubtotal }}</p>
      </div>
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label for="promo-start" class="field-label">{{ t('Starts (optional)') }}</label>
          <input id="promo-start" v-model="form.startsAt" type="datetime-local" class="field-input">
          <p v-if="errors.startsAt" class="mt-1 text-sm text-rose-700" role="alert">{{ errors.startsAt }}</p>
        </div>
        <div>
          <label for="promo-end" class="field-label">{{ t('Ends (optional)') }}</label>
          <input id="promo-end" v-model="form.endsAt" type="datetime-local" class="field-input">
          <p v-if="errors.endsAt" class="mt-1 text-sm text-rose-700" role="alert">{{ errors.endsAt }}</p>
        </div>
      </div>
      <p v-if="loaded.disabledByAdmin" class="text-sm text-rose-800">
        {{ t('FoodFlow switched this promotion off.') }}
        <span v-if="loaded.disabledReason" class="block">{{ t('Reason: {reason}', { reason: loaded.disabledReason }) }}</span>
      </p>
      <label v-else class="inline-flex items-center gap-2 text-sm">
        <input v-model="form.isActive" type="checkbox"> {{ t('Active') }}
      </label>

      <div class="flex gap-2">
        <AppButton type="submit" :loading="saving">{{ isEdit ? t('Save changes') : t('Create promotion') }}</AppButton>
        <RouterLink :to="{ name: 'restaurant-promotions' }" class="btn-secondary">{{ t('Cancel') }}</RouterLink>
      </div>
    </form>
  </div>
</template>
