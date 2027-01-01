<script lang="ts">
  import { previewModalVisible, previewModalData } from '../store';

  function closePreview() {
    previewModalVisible.set(false);
    previewModalData.set(null);
    const iframe = document.getElementById('preview-iframe') as HTMLIFrameElement;
    if (iframe) iframe.src = '';
  }

  function handleModalKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && $previewModalVisible) {
      closePreview();
    }
  }
</script>

<svelte:window on:keydown={handleModalKeydown} />

{#if $previewModalVisible}
  <!-- svelte-ignore a11y-click-events-have-key-events -->
  <!-- svelte-ignore a11y-no-static-element-interactions -->
  <div id="preview-modal" class="modal-overlay show" style="display: flex;">
      <div class="modal-card modal-preview">
          <div style="padding:14px 18px; border-bottom:1px solid var(--border); display:flex; justify-content:space-between; align-items:center;">
              <h3 style="margin:0; font-size:15px;">Invoice Document Preview</h3>
              <button type="button" class="icon-btn" on:click={closePreview} aria-label="Close preview">✕</button>
          </div>
          <div style="flex:1;"><iframe id="preview-iframe" title="PDF Preview"></iframe></div>
          <div style="padding:12px 18px; border-top:1px solid var(--border); display:flex; justify-content:flex-end; gap:10px; background: var(--surface-bg);">
              <button type="button" class="btn-secondary" on:click={closePreview}>Close Preview</button>
          </div>
      </div>
  </div>
{/if}
