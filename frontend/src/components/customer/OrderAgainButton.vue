<script setup>
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useCartStore } from '../../stores/cart.store.js';
import { useUiStore } from '../../stores/ui.store.js';
import { t } from '../../i18n/index.js';
import AppButton from '../shared/AppButton.vue';
import SwitchRestaurantDialog from './SwitchRestaurantDialog.vue';

/**
 * "Order again" (spec-21). The server rebuilds the cart; a cart from another
 * restaurant is the same conflict, and the same dialog, as adding one item.
 * On success the customer lands on the cart, which shows what was not re-added.
 */
const props = defineProps({
  orderId: { type: String, required: true },
  size: { type: String, default: 'sm' },
});

const router = useRouter();
const cart = useCartStore();
const ui = useUiStore();

const busy = ref(false);
const replacing = ref(false);
const conflictOpen = ref(false);
const conflict = ref({});

async function run(options) {
  await cart.reorder(props.orderId, options);
  conflictOpen.value = false;
  router.push({ name: 'cart' });
}

async function orderAgain() {
  busy.value = true;
  try {
    await run();
  } catch (err) {
    if (err.code === 'CART_RESTAURANT_MISMATCH') {
      conflict.value = err.details?.[0] ?? {};
      conflictOpen.value = true;
    } else if (err.code === 'NOTHING_TO_REORDER') {
      ui.toastError(t('None of the items in this order can be ordered again.'));
    } else {
      ui.toastError(err.message);
    }
  } finally {
    busy.value = false;
  }
}

async function replaceCart() {
  replacing.value = true;
  try {
    await run({ replace: true });
  } catch (err) {
    ui.toastError(err.code === 'NOTHING_TO_REORDER'
      ? t('None of the items in this order can be ordered again.')
      : err.message);
    conflictOpen.value = false;
  } finally {
    replacing.value = false;
  }
}
</script>

<template>
  <AppButton variant="secondary" :size="size" :loading="busy" data-testid="order-again" @click.prevent.stop="orderAgain">
    {{ t('Order again') }}
  </AppButton>
  <SwitchRestaurantDialog :open="conflictOpen" :conflict="conflict" :replacing="replacing"
                          @keep="conflictOpen = false" @replace="replaceCart" />
</template>
