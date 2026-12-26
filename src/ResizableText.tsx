import { useRef, useState, type TextareaHTMLAttributes } from "react";

// A text box that offers to go back to its normal size once you have dragged it
export function ResizableText(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [resized, setResized] = useState(false);
  const check = () => setResized(!!(box.current?.style.height || box.current?.style.width));

  return (
    <div className="resizable">
      <textarea {...props} ref={box} onPointerUp={check} />
      {resized && (
        <button type="button" className="small" onClick={() => {
          box.current!.style.height = "";
          box.current!.style.width = "";
          check();
        }}>
          Reset size
        </button>
      )}
    </div>
  );
}
