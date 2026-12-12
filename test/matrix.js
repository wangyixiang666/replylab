/* A deterministic mutation matrix. Hold the channel and payloads fixed,
   vary producer count, pulse handling and disposition of a real request. */
'use strict';
const treatments = {
  reply: 'MsgReply(id,EOK,NULL,0);',
  error: 'MsgError(id,EIO);',
  move: 'rcvid_t tmp=id; id=0; MsgReply(tmp,EOK,NULL,0);',
  copied: 'rcvid_t tmp=id; MsgError(tmp,EBUSY); MsgReply(id,EOK,NULL,0);',
  erase: 'id=0;',
  stop: 'if (id > 0) { return; }',
  leak: 'continue;',
  branch: 'if (id != 0) { MsgReply(id,0,NULL,0); } else { break; }',
  double: 'MsgReply(id,0,NULL,0); MsgError(id,EIO);',
  loopbreak: 'MsgError(id,EAGAIN); break;'
};
const onPulse = {
  skip:'if (id == 0) { continue; }',
  wrong:'if (id <= 0) { MsgReply(id,0,NULL,0); }',
  reject:'if (id == 0) { MsgError(id,EINVAL); }',
  stop:'if (id == 0) { return; }',
  fall:''
};
function* matrix() {
  for (const count of [1,2]) {
    for (const [mode,body] of Object.entries(treatments)) {
      for (const [policy,guard] of Object.entries(onPulse)) {
        const lines=['#include "replylab.h"', 'CHANNEL(queue);'];
        for (let a=0;a<count;a++) lines.push('TASK(tx'+a+') { MsgSend(queue_co,"f",2,NULL,0); }');
        lines.push('TASK(tick) { MsgSendPulse(queue_co,-1,_PULSE_CODE_MINAVAIL,2); }',
          'TASK(pump) { struct _pulse m;',
          '    for(int i=0; i<'+(count+1)+'; i++) {',
          '        rcvid_t id=MsgReceive(queue_ch,&m,sizeof m,NULL);',
          '        '+guard,
          '        '+body,
          '    }',
          '}');
        yield {id:'m'+count+'_'+mode+'_'+policy,src:lines.join('\n')+'\n'};
      }
    }
  }
}
module.exports = matrix;
