import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Copy, Check } from 'lucide-react';

export function RawJsonViewer({ title = 'Raw Response JSON', data }) {
  const [isOpen, setIsOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const formatted = data ? JSON.stringify(data, null, 2) : '// No data yet';

  const copyToClipboard = (e) => {
    e.stopPropagation();
    navigator.clipboard.writeText(formatted);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="debug-accordion">
      <div className="debug-header" onClick={() => setIsOpen(!isOpen)}>
        <div className="debug-title">
          {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <span>{title}</span>
        </div>
        {data && (
          <button className="btn-icon" onClick={copyToClipboard} title="Copy JSON">
            {copied ? <Check size={12} color="#10b981" /> : <Copy size={12} />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        )}
      </div>

      {isOpen && (
        <pre className="debug-body">
          {formatted}
        </pre>
      )}
    </div>
  );
}

