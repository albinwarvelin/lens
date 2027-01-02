import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { closeHistory } from '@tiptap/pm/history';

// Only an immediately preceding slash at the caret is eligible. Normal typing
// leaves the slash intact and naturally closes the suggestion.
export function offersFraction(textBeforeCaret, composing) {
  return !composing && textBeforeCaret.endsWith('/');
}

export function createExperiment(noteElement, mathElement, suggestion) {
  const note = new Editor({ element: noteElement, extensions: [StarterKit], content: '<p>Type ordinary notes here, including /.</p>' });
  let composing = false;
  let math;
  const offered = () => {
    const { $from, empty } = math.state.selection;
    return empty && offersFraction($from.parent.textBetween(0, $from.parentOffset, '\n'), composing);
  };
  const update = () => { suggestion.textContent = offered() ? 'Tab: insert fraction' : ''; };
  math = new Editor({
    element: mathElement,
    extensions: [StarterKit],
    enableInputRules: false,
    enablePasteRules: false,
    content: '<p>x</p>',
    onUpdate: update,
    onSelectionUpdate: update,
    editorProps: {
      handleDOMEvents: {
        compositionstart: () => { composing = true; update(); return false; },
        compositionend: () => { composing = false; queueMicrotask(update); return false; },
        keydown: (_view, event) => {
          if (event.key !== 'Tab' || event.isComposing || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || !offered()) return false;
          const position = math.state.selection.from;
          // One editor transaction makes the replacement undoable as a group.
          math.view.dispatch(closeHistory(math.state.tr));
          math.chain().focus().insertContentAt({ from: position - 1, to: position }, '\\frac{}{}').setTextSelection(position + 5).run();
          event.preventDefault();
          return true;
        },
      },
    },
  });
  return { note, math };
}
