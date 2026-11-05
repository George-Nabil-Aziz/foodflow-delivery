<script setup>
import { t } from '../../i18n/index.js';

/**
 * A report period (spec-26): from, to (calendar days) and the grouping. The
 * server refuses a period over a year or backwards and says why.
 */
const model = defineModel({ type: Object, required: true }); // { from, to, groupBy }
const emit = defineEmits(['apply']);
</script>

<template>
  <form class="flex flex-wrap items-end gap-3" @submit.prevent="emit('apply')">
    <div>
      <label for="period-from" class="field-label">{{ t('From') }}</label>
      <input id="period-from" v-model="model.from" type="date" class="field-input" required>
    </div>
    <div>
      <label for="period-to" class="field-label">{{ t('To') }}</label>
      <input id="period-to" v-model="model.to" type="date" class="field-input" required>
    </div>
    <div>
      <label for="period-group" class="field-label">{{ t('Group by') }}</label>
      <select id="period-group" v-model="model.groupBy" class="field-input">
        <option value="day">{{ t('Day') }}</option>
        <option value="week">{{ t('Week') }}</option>
        <option value="month">{{ t('Month') }}</option>
      </select>
    </div>
    <button type="submit" class="btn-primary">{{ t('Show') }}</button>
  </form>
</template>
