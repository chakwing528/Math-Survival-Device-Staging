// Staging-only input adapter. Keep the original A sample and shot timing.
import {InputController as Controls,TouchControlSurface as Surface} from '../batch3/candidate/js/input.js?v=44&base=fire';
export * from '../batch3/candidate/js/input.js?v=44&base=fire';
import {stopSfx} from '../batch3/candidate/js/audio.js?v=44';

export class InputController extends Controls {
 get fire(){return !!this._fire;}
 set fire(held){
  if(this._fire&&!held)stopSfx('shootSfx');
  this._fire=held;
 }
 bind(){
  if(this.bound)return;
  super.bind();
  // Also see a release outside the canvas, or while another mouse button is held.
  this._releaseMouse=e=>{if(e.button===0&&!e.sourceCapabilities?.firesTouchEvents)this.fire=false;};
  window.addEventListener('mouseup',this._releaseMouse,true);
 }
 dispose(){window.removeEventListener('mouseup',this._releaseMouse,true);super.dispose();}
}
export class TouchControlSurface extends Surface {
 bind(){
  if(this.bound)return;
  super.bind();
  // The button captures the pointer, so pointerleave alone won't see slide-out.
  this._listen(this.fireButton,'pointermove',e=>{
   if(e.pointerId!==this.firePointer)return;
   const r=this.fireButton.getBoundingClientRect();
   const x=(e.clientX-r.left)/r.width*2-1,y=(e.clientY-r.top)/r.height*2-1;
   if(x*x+y*y>1)this._endFire(e);
  });
  this._listen(this.fireButton,'lostpointercapture',this._onFireEnd);
 }
}
