/* A small, deterministic ZIP writer for the offline test kit. The file names
   are constants. Stored entries need no codec and open in native ZIP tools. */
(function () {
  'use strict';
  function zip(entries) {
    const utf8 = new TextEncoder(), blocks = [], index = [];
    let size = 0;
    function header(length, signature) {
      const bytes = new DataView(new ArrayBuffer(length));
      bytes.setUint32(0, signature, true);
      return bytes;
    }
    for (const [file, text] of Object.entries(entries)) {
      const name = utf8.encode(file), body = utf8.encode(text);
      let crc = -1;
      for (const b of body) {
        crc ^= b;
        for (let i=0; i<8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
      }
      const local = header(30, 0x04034b50);
      local.setUint16(4, 20, true);
      local.setUint16(12, 33, true); // Earliest representable date, 1980-01-01
      local.setUint32(14, ~crc, true);
      local.setUint32(18, body.length, true);
      local.setUint32(22, body.length, true);
      local.setUint16(26, name.length, true);
      const entry = header(46, 0x02014b50);
      entry.setUint16(4, 20, true);
      new Uint8Array(entry.buffer, 6, 26).set(new Uint8Array(local.buffer, 4));
      entry.setUint32(42, size, true);
      blocks.push(local, name, body);
      index.push(entry, name);
      size += local.byteLength + name.length + body.length;
    }
    const end = header(22, 0x06054b50);
    end.setUint16(8, index.length/2, true);
    end.setUint16(10, index.length/2, true);
    end.setUint32(12, index.reduce((n, x) => n + x.byteLength, 0), true);
    end.setUint32(16, size, true);
    return new Blob([...blocks, ...index, end], {type:'application/zip'});
  }
  window.RSKit = function (before, after, schedule, admissionOrder) {
    const order = admissionOrder || RSTarget.deliveryOrder(before, schedule);
    const admission = order.map(i => before.tasks[i].name);
    const guide = [
      'ReplyLab | Compare two QNX 8.0 runs', '',
      admission.length ? 'Shared producer prefix: ' + admission.join(' -> ') :
        'Free-running tests. The selected trace does not impose a delivery order.',
      'The gate controls only this prefix. It cannot enforce an entire schedule.',
      'Review both C files before building. Use a disposable test target.', '',
      'On the host, activate QNX SDP 8.0, then run', '',
      'qcc -Vgcc_ntox86_64 -std=gnu11 -o before before.c',
      'qcc -Vgcc_ntox86_64 -std=gnu11 -o after after.c', '',
      'Copy both executables to a QNX 8.0 x86-64 target. Run separately.', '',
      './before 2>before.rlp', 'echo $?', './after 2>after.rlp', 'echo $?', '',
      'In ReplyLab, open the corresponding .slice.c before importing each log',
      'in Captures. A missing END or watchdog exit 124 alone is inconclusive.', ''
    ];
    return zip({
      'README.txt': guide.join('\n'),
      'before.c': RSTarget.emit(before, schedule, order),
      'after.c': RSTarget.emit(after, null, order),
      'before.slice.c': before.src,
      'after.slice.c': after.src,
      'trace.json': JSON.stringify({format:'replylab/1', source:before.src, schedule,
        ...ReplyLab.replay(before, schedule)}, null, 2)+'\n',
      'LICENSE': RSNative.license
    });
  };
})();
