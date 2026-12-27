import { createPortal } from 'react-dom';
import { Dialog } from '../components/ui';
import ExperienceLibrary from './ExperienceLibrary';

export default function ExperiencePicker({ onClose }: { onClose: () => void }) {
  return createPortal(
    <Dialog wide title="选择设计经验" onClose={onClose}>
      <ExperienceLibrary
        pick={(text) => {
          window.dispatchEvent(new CustomEvent('poster:ai-experience', { detail: { text } }));
          onClose();
        }}
      />
    </Dialog>,
    document.body,
  );
}
