<script lang="ts">
  import { previewModalVisible, previewModalData } from '../store';

  function closePreview() {
    previewModalVisible.set(false);
    previewModalData.set(null);
    const iframe = document.getElementById('preview-iframe') as HTMLIFrameElement;
    if (iframe) iframe.src = '';
  }
</script>

{#if $previewModalVisible}
  <!-- svelte-ignore a11y-click-events-have-key-events -->
  <!-- svelte-ignore a11y-no-static-element-interactions -->
  <div id="preview-modal" class="modal-overlay show" style="display: flex;">
      <div class="modal-card">
          <div style="padding:15px; border-bottom:1px solid var(--border); display:flex; justify-content:space-between; align-items:center;">
              <h3 style="margin:0; font-family:'Outfit', sans-serif;">Invoice Document Preview</h3>
              <button on:click={closePreview} style="border:none; background:none; font-size:16px; cursor:pointer; color:var(--text);">✕</button>
          </div>
          <div style="flex:1;"><iframe id="preview-iframe" title="PDF Preview"></iframe></div>
          <div style="padding:15px; border-top:1px solid var(--border); display:flex; justify-content:flex-end; gap:10px;">
              <button class="btn-secondary" on:click={closePreview} style="padding:8px 16px;">Close Preview</button>
          </div>
      </div>
  </div>
{/if}
