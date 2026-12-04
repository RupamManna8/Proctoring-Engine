import React, { useRef, useState } from 'react';
import { UploadCloud, Music, FileAudio } from 'lucide-react';

export function AudioUploader({ onFileSelected, onLoadSample, loadedFileName, loadedFileSize }) {
  const fileInputRef = useRef(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const handleFile = (file) => {
    if (!file) return;
    onFileSelected(file);
  };

  return (
    <div className="audio-uploader-module">
      <div
        className={`dropzone ${isDragOver ? 'dragover' : ''}`}
        onClick={() => fileInputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          if (e.dataTransfer.files?.[0]) handleFile(e.dataTransfer.files[0]);
        }}
      >
        <UploadCloud size={32} className="dropzone-icon" />
        <div className="dropzone-title">Click to upload or drag & drop audio</div>
        <div className="dropzone-subtitle">Supported formats: WAV, MP3, OGG, FLAC</div>
        <input
          type="file"
          ref={fileInputRef}
          style={{ display: 'none' }}
          accept=".wav,.mp3,.ogg,.flac,audio/wav,audio/mpeg,audio/ogg,audio/flac"
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
      </div>

      <div className="uploader-sample-bar">
        <button className="btn" onClick={onLoadSample} title="Fetch standard harvard.wav sample">
          <Music size={14} />
          <span>Load Sample Audio (harvard.wav)</span>
        </button>

        {loadedFileName && (
          <div className="file-info-badge">
            <FileAudio size={14} />
            <span>{loadedFileName} ({loadedFileSize})</span>
          </div>
        )}
      </div>
    </div>
  );
}

