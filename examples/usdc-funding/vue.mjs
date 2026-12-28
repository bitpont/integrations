import { defineComponent, h, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue';
import { parseFundingOrder } from './funding.mjs';
import { mountGasReview, mountUsdcReview } from './source-panel.mjs';

// Keep all wallet reads in the host. Render no order data or links on the server.
export const BitpontFundingReview = defineComponent({
  name: 'BitpontFundingReview',
  inheritAttrs: false,
  props: ['enabled', 'mode', 'order', 'sourceRevision', 'read'],
  setup(props) {
    const root = ref(null);
    const active = ref(true);
    let panel;

    function eligible() {
      const revision = props.sourceRevision;
      return props.enabled === true && typeof props.read === 'function' &&
        (Number.isSafeInteger(revision) || (typeof revision === 'string' && revision.trim() !== '')) &&
        !!parseFundingOrder(props.order, props.mode);
    }

    function clear() {
      panel?.destroy();
      panel = undefined;
    }

    function sync() {
      clear();
      if (!active.value || !root.value || !eligible()) return;
      const { accountId, network, asset, amount, expiresAt } = props.order;
      const terms = { accountId, network, asset, amount, expiresAt };
      const mount = props.mode === 'gas' ? mountGasReview : mountUsdcReview;
      const read = props.read;
      panel = mount(root.value, terms, signal => read({ ...terms }, signal));
    }

    // Read individual fields so in-place order changes are observed too.
    onMounted(() => {
      watch([
        root, active, () => props.enabled, () => props.mode, () => props.sourceRevision, () => props.read,
        () => props.order?.accountId, () => props.order?.network, () => props.order?.asset,
        () => props.order?.amount, () => props.order?.expiresAt
      ], sync, { immediate: true, flush: 'post' });
    });
    onDeactivated(() => {
      active.value = false;
      clear();
    });
    onActivated(() => { active.value = true; });
    onBeforeUnmount(clear);

    return () => eligible() ? h('div', { ref: root }) : null;
  }
});
