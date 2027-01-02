/**
 * luci-theme-shadcn: interactive 3D dotted globe for the login page.
 * Copyright 2025 eamonxg <eamonxiong@gmail.com>
 * Licensed to the public under the Apache License 2.0.
 *
 * Bundles cobe v0.6.5 by Shu Ding (https://github.com/shuding/cobe), MIT License.
 */
(function () {
  "use strict";

  var canvas = document.getElementById("login-globe");
  var wrap = document.getElementById("login-globe-wrap");
  if (!canvas || !wrap) return;

  // Skip WebGL setup when the split visual panel is hidden (mobile viewports)
  if (!wrap.offsetWidth && !wrap.offsetHeight) {
    var mq = window.matchMedia("(min-width: 64rem)");
    var onDesktop = function (e) {
      if (e.matches) {
        mq.removeEventListener("change", onDesktop);
        boot();
      }
    };
    mq.addEventListener("change", onDesktop);
    return;
  }

  boot();

  function boot() {
    var createGlobe = (function () {
      /* esm.sh - cobe@0.6.5 */
var T=["x","y","z"],u=function(e){Object.assign(this,{uniforms:{},geometry:{vertices:[{x:0,y:0,z:0}]},mode:0,modifiers:{},attributes:[],multiplier:1,buffers:[]}),Object.assign(this,e),this.prepareProgram(),this.prepareUniforms(),this.prepareAttributes()};u.prototype.compileShader=function(e,t){var i=this.gl.createShader(e);return this.gl.shaderSource(i,t),this.gl.compileShader(i),i},u.prototype.prepareProgram=function(){var e=this.gl,t=this.vertex,i=this.fragment,s=e.createProgram();e.attachShader(s,this.compileShader(35633,t)),e.attachShader(s,this.compileShader(35632,i)),e.linkProgram(s),e.useProgram(s),this.program=s},u.prototype.prepareUniforms=function(){for(var e=Object.keys(this.uniforms),t=0;t<e.length;t+=1){var i=this.gl.getUniformLocation(this.program,e[t]);this.uniforms[e[t]].location=i}},u.prototype.prepareAttributes=function(){this.geometry.vertices!==void 0&&this.attributes.push({name:"aPosition",size:3}),this.geometry.normal!==void 0&&this.attributes.push({name:"aNormal",size:3}),this.attributeKeys=[];for(var e=0;e<this.attributes.length;e+=1)this.attributeKeys.push(this.attributes[e].name),this.prepareAttribute(this.attributes[e])},u.prototype.prepareAttribute=function(e){for(var t=this.geometry,i=this.multiplier,s=t.vertices,l=t.normal,r=new Float32Array(i*s.length*e.size),a=0;a<i;a+=1)for(var o=e.data&&e.data(a,i),n=a*s.length*e.size,f=0;f<s.length;f+=1)for(var h=0;h<e.size;h+=1){var c=this.modifiers[e.name];r[n]=c!==void 0?c(o,f,h,this):e.name==="aPosition"?s[f][T[h]]:e.name==="aNormal"?l[f][T[h]]:o[h],n+=1}this.attributes[this.attributeKeys.indexOf(e.name)].data=r,this.prepareBuffer(this.attributes[this.attributeKeys.indexOf(e.name)])},u.prototype.prepareBuffer=function(e){var t=e.data,i=e.name,s=e.size,l=this.gl.createBuffer();this.gl.bindBuffer(34962,l),this.gl.bufferData(34962,t,35044);var r=this.gl.getAttribLocation(this.program,i);this.gl.enableVertexAttribArray(r),this.gl.vertexAttribPointer(r,s,5126,!1,0,0),this.buffers[this.attributeKeys.indexOf(e.name)]={buffer:l,location:r,size:s}},u.prototype.render=function(e){var t=this,i=this.uniforms,s=this.multiplier,l=this.gl;l.useProgram(this.program);for(var r=0;r<this.buffers.length;r+=1){var a=this.buffers[r],o=a.location,n=a.buffer,f=a.size;l.enableVertexAttribArray(o),l.bindBuffer(34962,n),l.vertexAttribPointer(o,f,5126,!1,0,0)}Object.keys(e).forEach(function(h){i[h].value=e[h].value}),Object.keys(i).forEach(function(h){var c=i[h];t.uniformMap[c.type](c.location,c.value)}),l.drawArrays(this.mode,0,s*this.geometry.vertices.length),this.onRender&&this.onRender(this)},u.prototype.destroy=function(){for(var e=0;e<this.buffers.length;e+=1)this.gl.deleteBuffer(this.buffers[e].buffer);this.gl.deleteProgram(this.program),this.gl=null};var p=function(e){var t=this,i=e||{},s=i.canvas;s===void 0&&(s=document.querySelector("canvas"));var l=i.context;l===void 0&&(l={});var r=i.contextType;r===void 0&&(r="experimental-webgl");var a=i.settings;a===void 0&&(a={});var o=s.getContext(r,Object.assign({alpha:!1,antialias:!1},l));Object.assign(this,{gl:o,canvas:s,uniforms:{},instances:new Map,shouldRender:!0}),Object.assign(this,{devicePixelRatio:1,clearColor:[1,1,1,1],position:{x:0,y:0,z:2},clip:[.001,100]}),Object.assign(this,a),this.uniformMap={float:function(n,f){return o.uniform1f(n,f)},vec2:function(n,f){return o.uniform2fv(n,f)},vec3:function(n,f){return o.uniform3fv(n,f)},vec4:function(n,f){return o.uniform4fv(n,f)},mat2:function(n,f){return o.uniformMatrix2fv(n,!1,f)},mat3:function(n,f){return o.uniformMatrix3fv(n,!1,f)},mat4:function(n,f){return o.uniformMatrix4fv(n,!1,f)}},o.enable(o.DEPTH_TEST),o.depthFunc(o.LEQUAL),o.getContextAttributes().alpha===!1&&(o.clearColor.apply(o,this.clearColor),o.clearDepth(1)),this.onSetup&&this.onSetup(o),window.addEventListener("resize",function(){return t.resize()}),this.resize(),this.render()};p.prototype.resize=function(){var e=this.gl,t=this.canvas,i=this.devicePixelRatio,s=this.position;t.width=t.clientWidth*i,t.height=t.clientHeight*i;var l=e.drawingBufferWidth,r=e.drawingBufferHeight,a=l/r;e.viewport(0,0,l,r);var o=Math.tan(Math.PI/180*22.5),n=[1,0,0,0,0,1,0,0,0,0,1,0,s.x,s.y,(a<1?1:a)*-s.z,1];this.uniforms.uProjectionMatrix={type:"mat4",value:[.5/o,0,0,0,0,a/o*.5,0,0,0,0,-(this.clip[1]+this.clip[0])/(this.clip[1]-this.clip[0]),-1,0,0,-2*this.clip[1]*(this.clip[0]/(this.clip[1]-this.clip[0])),0]},this.uniforms.uViewMatrix={type:"mat4",value:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]},this.uniforms.uModelMatrix={type:"mat4",value:n}},p.prototype.toggle=function(e){e!==this.shouldRender&&(this.shouldRender=e!==void 0?e:!this.shouldRender,this.shouldRender&&this.render())},p.prototype.render=function(){var e=this;this.gl.clear(16640),this.instances.forEach(function(t){t.render(e.uniforms)}),this.onRender&&this.onRender(this),this.shouldRender&&requestAnimationFrame(function(){return e.render()})},p.prototype.add=function(e,t){t===void 0&&(t={uniforms:{}}),t.uniforms===void 0&&(t.uniforms={}),Object.assign(t.uniforms,JSON.parse(JSON.stringify(this.uniforms))),Object.assign(t,{gl:this.gl,uniformMap:this.uniformMap});var i=new u(t);return this.instances.set(e,i),i},p.prototype.remove=function(e){var t=this.instances.get(e);t!==void 0&&(t.destroy(),this.instances.delete(e))},p.prototype.destroy=function(){var e=this;this.instances.forEach(function(t,i){t.destroy(),e.instances.delete(i)}),this.toggle(!1)};var F=p;var V="phi",I="theta",g="mapSamples",K="mapBrightness",L="baseColor",G="markerColor",X="glowColor",v="markers",J="diffuse",U="devicePixelRatio",N="dark",q="offset",H="scale",W="opacity",_="mapBaseBrightness",k={[V]:"z",[I]:"A",[g]:"k",[K]:"D",[L]:"S",[G]:"T",[X]:"y",[J]:"E",[N]:"F",[q]:"x",[H]:"B",[W]:"U",[_]:"G"},{PI:m,sin:R,cos:B,sqrt:j,atan2:Z,floor:d,max:$,pow:ee,log2:te}=Math,Q=2.23606797749979,O=1.618033988749895,ie=.7202100452062783,E=6.283185307179586,Y=3.8832220774509327,C=.618033988749895,re=(e,t)=>{let i=[e[0],e[2],e[1]],s=1/t,l=$(2,d(te(Q*t*m*(1-i[2]*i[2]))*ie)),r=ee(O,l)/Q,a=[d(r+.5),d(r*O+.5)],o=[(a[0]+1)*C%1*E-Y,(a[1]+1)*C%1*E-Y],n=[-2*a[0],-2*a[1]],f=[Z(i[1],i[0]),i[2]-1],h=o[0]*n[1]-n[0]*o[1],c=[d((n[1]*f[0]-o[1]*(f[1]*t+1))/h),d((-n[0]*f[0]+o[0]*(f[1]*t+1))/h)],A=m,b=[0,0,0];for(let y=0;y<4;y++){let w=a[0]*(c[0]+y%2)+a[1]*(c[1]+d(y*.5));if(w>t)continue;let S=w*C%1*E,z=1-2*w*s,P=j(1-z*z),x=[B(S)*P,R(S)*P,z],D=j((i[0]-x[0])**2+(i[1]-x[1])**2+(i[2]-x[2])**2);D<A&&(A=D,b=x)}return[b[0],b[2],b[1]]},M=(e,t)=>[].concat(...e.map(i=>{let[s,l]=i.location;s=s*m/180,l=l*m/180-m;let r=B(s),a=[-r*B(l),R(s),r*R(l)];return[...re(a,t),i.size,...i.color?[...i.color,1]:[0,0,0,0]]}),[0,0,0,0,0,0,0,0]),se=(e,t)=>{let i=(r,a,o)=>({type:r,value:typeof t[a]>"u"?o:t[a]}),s=e.getContext("webgl2")?"webgl2":e.getContext("webgl")?"webgl":"experimental-webgl",l=new F({canvas:e,contextType:s,context:{alpha:!0,stencil:!1,antialias:!0,depth:!1,preserveDrawingBuffer:!1,...t.context},settings:{[U]:t[U]||1,onSetup:r=>{let a=r.RGB,o=r.UNSIGNED_BYTE,n=r.TEXTURE_2D,f=r.createTexture();r.bindTexture(n,f),r.texImage2D(n,0,a,1,1,0,a,o,new Uint8Array([0,0,0,0]));let h=new Image;h.onload=()=>{r.bindTexture(n,f),r.texImage2D(n,0,a,a,o,h),r.generateMipmap(n);let c=r.getParameter(r.CURRENT_PROGRAM),A=r.getUniformLocation(c,"H");r.texParameteri(n,r.TEXTURE_MIN_FILTER,r.NEAREST),r.texParameteri(n,r.TEXTURE_MAG_FILTER,r.NEAREST),r.uniform1i(A,0)},h.src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAACAAQAAAADMzoqnAAAAAXNSR0IArs4c6QAABA5JREFUeNrV179uHEUAx/Hf3JpbF+E2VASBsmVKTBcpKJs3SMEDcDwBiVJAAewYEBUivIHT0uUBIt0YCovKD0CRjUC4QfHYh8hYXu+P25vZ2Zm9c66gMd/GJ/tz82d3bk8GN4SrByYF2366FNTACIAkivVAAazQdnf3MvAlbNUQfOPAdQDvSAimMWhwy4I2g4SU+Kp04ISLpPBAKLxPyic3O/CCi+Y7rUJbiodcpDOFY7CgxCEXmdYD2EYK2s5lApOx5pEDDYCUwM1XdJUwBV11QQMg59kePSCaPAASQMEL2hwo6TJFgxpg+TgC2ymXPbuvc40awr3D1QCFfbH9kcoqAOkZozpQo0aqAGQRKCog/+tjkgbNFEtg2FffBvBGlSxHoAaAa1u6X4PBAwDiR8FFsrQgeUhfJTSALaB9jy5NCybJPn1SVFiWk7ywN+KzhH1aKAuydhGkbEF4lWohLXDXavlyFgHY7LBnLRdlAP6BS5Cc8RfVDXbkwN/oIvmY+6obbNeBP0JwTuMGu9gTzy1Q4RS/cWpfzszeYwd+CAFrtBW/Hur0gLbJGlD+/OjVwe/drfBxkbbg63dndEDfiEBlAd7ac0BPe1D6Jd8dfbLH+RI0OzseFB5s01/M+gMdAeluLOCAuaUA9Lezo/vSgXoCX9rtEiXnp7Q1W/CNyWcd8DXoS6jH/YZ5vAJEWY2dXFQe2TUgaFaNejCzJ98g6HnlVrsE58sDcYqg+9XY75fPqdoh/kRQWiXKg8MWlJQxUFMPjqnyujhFBE7UxIMjyszk0QwQlFsezImsyvUYYYVED2pk6m0Tg8T04Fwjk2kdAwSACqlM6gRRt3vQYAFGX0Ah7Ebx1H+MDRI5ui0QldH4j7FGcm90XdxD2Jg1AOEAVAKhEFXSn4cKUELurIAKwJ3MArypPscQaLhJFICJ0ohjDySAdH8AhDtCiTuMycH8CXzhH9jUACAO5uMhoAwA5i+T6WAKmmAqnLy80wxHqIPFYpqCwxGaYLt4Dyievg5kEoVEUAhs6pqKgFtDQYOuaXypaWKQfIuwwoGSZgfLsu/XAtI8cGN+h7Cc1A5oLOMhwlIPXuhu48AIvsSBkvtV9wsJRKCyYLfq5lTrQMFd1a262oqBck9K1V0YjQg0iEYYgpS1A9GlXQV5cykwm4A7BzVsxQqo7E+zCegO7Ma7yKgsuOcfKbMBwLC8wvVNYDsANYalEpOAa6zpWjTeMKGwEwC1CiQewJc5EKfgy7GmRAZA4vUVGwE2dPM/g0xuAInE/yG5aZ8ISxWGfYigUVbdyBElTHh2uCwGdfCkOLGgQVBh3Ewp+/QK4CDlR5Ws/Zf7yhCf8pH7vinWAvoVCQ6zz0NX5V/6GkAVV+2/5qsJ/gU8bsxpM8IeAQAAAABJRU5ErkJggg=="}}});return l.add("",{vertex:"attribute vec3 aPosition;uniform mat4 uProjectionMatrix;uniform mat4 uModelMatrix;uniform mat4 uViewMatrix;void main(){gl_Position=uProjectionMatrix*uModelMatrix*uViewMatrix*vec4(aPosition,1.);}",fragment:"precision highp float;uniform vec2 w,x;uniform vec3 S,T,y;uniform vec4 u[64*2];uniform float z,A,k,B,C,D,E,F,U,G;uniform sampler2D H;float I=1./k;mat3 J(float a,float b){float c=cos(a),d=cos(b),e=sin(a),f=sin(b);return mat3(d,f*e,-f*c,0.,c,e,f,d*-e,d*c);}vec3 K(vec3 c,out float v){c=c.xzy;float p=max(2.,floor(log2(2.236068*k*3.141593*(1.-c.z*c.z))*.72021));vec2 g=floor(pow(1.618034,p)/2.236068*vec2(1,1.618034)+.5),d=fract((g+1.)*.618034)*6.283185-3.883222,e=-2.*g,f=vec2(atan(c.y,c.x),c.z-1.),q=floor(vec2(e.y*f.x-d.y*(f.y*k+1.),-e.x*f.x+d.x*(f.y*k+1.))/(d.x*e.y-e.x*d.y));float n=3.141593;vec3 r;for(float h=0.;h<4.;h+=1.){vec2 s=vec2(mod(h,2.),floor(h*.5));float j=dot(g,q+s);if(j>k)continue;float a=j,b=0.;if(a>=524288.)a-=524288.,b+=.803894;if(a>=262144.)a-=262144.,b+=.901947;if(a>=131072.)a-=131072.,b+=.950973;if(a>=65536.)a-=65536.,b+=.475487;if(a>=32768.)a-=32768.,b+=.737743;if(a>=16384.)a-=16384.,b+=.868872;if(a>=8192.)a-=8192.,b+=.934436;if(a>=4096.)a-=4096.,b+=.467218;if(a>=2048.)a-=2048.,b+=.733609;if(a>=1024.)a-=1024.,b+=.866804;if(a>=512.)a-=512.,b+=.433402;if(a>=256.)a-=256.,b+=.216701;if(a>=128.)a-=128.,b+=.108351;if(a>=64.)a-=64.,b+=.554175;if(a>=32.)a-=32.,b+=.777088;if(a>=16.)a-=16.,b+=.888544;if(a>=8.)a-=8.,b+=.944272;if(a>=4.)a-=4.,b+=.472136;if(a>=2.)a-=2.,b+=.236068;if(a>=1.)a-=1.,b+=.618034;float l=fract(b)*6.283185,i=1.-2.*j*I,m=sqrt(1.-i*i);vec3 o=vec3(cos(l)*m,sin(l)*m,i);float t=length(c-o);if(t<n)n=t,r=o;}v=n;return r.xzy;}void main(){vec2 f=1./w,a=(gl_FragCoord.xy*f*2.-1.)/B-x*vec2(1,-1)*f;a.x*=w.x*f.y;float c=dot(a,a);vec4 t=vec4(0);float j=0.;int V=int(C);if(c<=.64){float b;vec4 e=vec4(0);vec3 v=vec3(0,0,1),l=normalize(vec3(a,sqrt(.64-c)));mat3 L=J(A,z);float g=dot(l,v);vec3 m=l*L,h=K(m,b);float n=asin(h.y),i=acos(-h.x/cos(n));i=h.z<0.?-i:i;float M=max(texture2D(H,vec2(i*.5/3.141593,-(n/3.141593+.5))).x,G),N=smoothstep(8e-3,0.,b),o=pow(g,E)*D,p=M*N*o,W=mix((1.-p)*pow(g,.4),p,F)+.1;e+=vec4(S*W,1.);float X=0.;for(int d=0;d<128;d+=2){if(d>=V)break;vec4 q=u[d],O=u[d+1];vec3 P=q.xyz;float r=q.w;vec3 Y=P-m;b=length(Y);if(b<r){float Q=r*.5,s=smoothstep(Q,0.,b);X+=s,e.xyz=O.w>.5?mix(e.xyz,O.xyz,s*o):mix(e.xyz,T,s*o);}}e.xyz+=pow(1.-g,4.)*y,t+=e*(1.+U)*.5,j=pow(dot(normalize(vec3(-a,sqrt(1.-c))),vec3(0,0,1)),4.)*smoothstep(0.,1.,.2/(c-.64));}else{float R=sqrt(.2/(c-.64));j=smoothstep(.5,1.,R/(R+1.));}gl_FragColor=t+vec4(j*y,j);}",uniforms:{w:{type:"vec2",value:[t.width,t.height]},z:i("float",V),A:i("float",I),k:i("float",g),D:i("float",K),G:i("float",_),S:i("vec3",L),T:i("vec3",G),E:i("float",J),y:i("vec3",X),F:i("float",N),u:{type:"vec4",value:M(t[v],t[g])},C:{type:"float",value:t[v].length*2},x:i("vec2",q,[0,0]),B:i("float",H,1),U:i("float",W,1)},mode:4,geometry:{vertices:[{x:-100,y:100,z:0},{x:-100,y:-100,z:0},{x:100,y:100,z:0},{x:100,y:-100,z:0},{x:-100,y:-100,z:0},{x:100,y:100,z:0}]},onRender:({uniforms:r})=>{let a={};if(t.onRender){a=t.onRender(a)||a;for(let o in k)a[o]!==void 0&&(r[k[o]].value=a[o]);if(a[v]!==void 0){let o=a[g]!==void 0?a[g]:r.k.value;r.u.value=M(a[v],o),r.C.value=a[v].length}a.width&&a.height&&(r.w.value=[a.width,a.height]),a[g]!==void 0&&(r.u.value=M(a[v]||t[v],a[g]))}}}),l};return se;
    })();
    if (typeof createGlobe !== "function") return;

    var RAD = Math.PI / 180;
    var TWO_PI = Math.PI * 2;
    var coordBtn = document.getElementById("login-globe-coord");
    var coordText = document.getElementById("login-globe-text");
    var stage = canvas.closest(".login-image-inner");

    // Offline, zero-permission timezone city -> [lat, lng] table (works on http://192.168.1.1 without WAN)
    var TZ_PACK =
      "Shanghai,31.2,121.5|Chongqing,29.6,106.6|Harbin,45.8,126.5|Urumqi,43.8,87.6|" +
      "Hong_Kong,22.3,114.2|Macau,22.2,113.5|Taipei,25,121.6|Tokyo,35.7,139.7|" +
      "Seoul,37.6,127|Singapore,1.4,103.8|Kuala_Lumpur,3.1,101.7|Bangkok,13.8,100.5|" +
      "Ho_Chi_Minh,10.8,106.6|Jakarta,-6.2,106.9|Manila,14.6,121|Kolkata,22.6,88.4|" +
      "Calcutta,22.6,88.4|Dubai,25.2,55.3|Riyadh,24.7,46.7|Jerusalem,31.8,35.2|" +
      "London,51.5,-.1|Dublin,53.4,-6.3|Paris,48.9,2.4|Berlin,52.5,13.4|" +
      "Amsterdam,52.4,4.9|Zurich,47.4,8.5|Madrid,40.4,-3.7|Rome,41.9,12.5|" +
      "Vienna,48.2,16.4|Warsaw,52.2,21|Prague,50.1,14.4|Stockholm,59.3,18.1|" +
      "Oslo,59.9,10.8|Helsinki,60.2,24.9|Copenhagen,55.7,12.6|Istanbul,41,29|" +
      "Moscow,55.8,37.6|Kyiv,50.5,30.5|Reykjavik,64.2,-21.9|New_York,40.7,-74|" +
      "Chicago,41.9,-87.6|Denver,39.7,-105|Los_Angeles,34.1,-118.2|Phoenix,33.5,-112.1|" +
      "Anchorage,61.2,-149.9|Toronto,43.7,-79.4|Vancouver,49.3,-123.1|Mexico_City,19.4,-99.1|" +
      "Sao_Paulo,-23.6,-46.6|Buenos_Aires,-34.6,-58.4|Santiago,-33.5,-70.7|Bogota,4.7,-74.1|" +
      "Honolulu,21.3,-157.9|Sydney,-33.9,151.2|Melbourne,-37.8,145|Brisbane,-27.5,153|" +
      "Perth,-32,115.9|Auckland,-36.9,174.8|Cairo,30,31.2|Johannesburg,-26.2,28.1|" +
      "Lagos,6.5,3.4|Nairobi,-1.3,36.8";

    var HUBS = [
      [39.90, 116.41], [35.68, 139.65], [1.35, 103.82],
      [50.11, 8.68], [51.51, -0.13], [37.77, -122.42],
      [40.71, -74.01], [-33.87, 151.21], [-23.55, -46.63]
    ];

    function detectHome() {
      var tz = "";
      try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
      if (tz) {
        var city = tz.slice(tz.lastIndexOf("/") + 1);
        var entries = TZ_PACK.split("|");
        for (var i = 0; i < entries.length; i++) {
          var p = entries[i].split(",");
          if (p[0] === city) return [+p[1], +p[2]];
        }
      }
      var lng = -(new Date().getTimezoneOffset() / 60) * 15;
      var south = /^(Australia|Pacific\/Auckland|Antarctica|Africa\/Johannesburg|America\/(Sao_Paulo|Argentina|Santiago|Lima))/.test(tz);
      return [south ? -28 : 30, Math.max(-180, Math.min(180, lng))];
    }

    function formatCoord(lat, lng) {
      return Math.abs(lat).toFixed(1) + "\u00b0" + (lat >= 0 ? "N" : "S") +
        " \u00b7 " + Math.abs(lng).toFixed(1) + "\u00b0" + (lng >= 0 ? "E" : "W");
    }

    function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

    var home = detectHome();
    var homePhi = (1.5 * Math.PI - home[1] * RAD + TWO_PI) % TWO_PI;
    var homeTheta = clamp(home[0] * RAD * 0.72, -0.48, 0.48);

    // Location & local time-of-day atmosphere easter egg
    var hour = new Date().getHours();
    var isAuroraZone = Math.abs(home[0]) >= 58 || hour >= 22 || hour < 5;
    var isGoldenHour = !isAuroraZone && ((hour >= 5 && hour < 8) || (hour >= 17 && hour < 20));
    var mood = isAuroraZone ? "aurora" : isGoldenHour ? "golden" : "day";
    if (stage) stage.setAttribute("data-globe-mood", mood);

    var filteredHubs = [];
    for (var i = 0; i < HUBS.length; i++) {
      var dLat = HUBS[i][0] - home[0];
      var dLng = HUBS[i][1] - home[1];
      if (dLat * dLat + dLng * dLng > 36) {
        filteredHubs.push({ location: HUBS[i], size: 0.036 });
      }
    }

    if (coordBtn && coordText) {
      coordText.textContent = formatCoord(home[0], home[1]);
      coordBtn.hidden = false;
    }

    var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    var phi = homePhi;
    var theta = homeTheta;
    var pointerX = null;
    var dragDelta = 0;
    var dragSpring = 0;
    var flying = false;
    var flare = 0.65;
    var pulseT = 0;
    var visible = true;
    var globe = null;
    var width = 0;

    function beaconPalette(isDark) {
      if (mood === "aurora") return isDark ? [0.22, 0.90, 0.74] : [0.06, 0.68, 0.56];
      if (mood === "golden") return isDark ? [0.98, 0.62, 0.28] : [0.92, 0.44, 0.16];
      return isDark ? [0.54, 0.59, 0.99] : [0.35, 0.40, 0.91];
    }

    function glowPalette(isDark) {
      if (mood === "aurora") return isDark ? [0.14, 0.34, 0.40] : [0.88, 0.96, 0.98];
      if (mood === "golden") return isDark ? [0.32, 0.22, 0.28] : [0.99, 0.95, 0.92];
      return isDark ? [0.20, 0.23, 0.42] : [0.94, 0.96, 1];
    }

    function buildMarkers(homeSize, homeColor) {
      var list = filteredHubs.slice();
      list.push({ location: home, size: homeSize, color: homeColor });
      return list;
    }

    function mountGlobe() {
      if (globe) { globe.destroy(); globe = null; }
      width = Math.max(280, Math.round(wrap.clientWidth));
      if (!width) return;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var isDark = document.documentElement.getAttribute("data-darkmode") === "true";
      var homeColor = beaconPalette(isDark);
      var hubColor = isDark ? [0.46, 0.51, 0.88] : [0.48, 0.52, 0.76];

      try {
        globe = createGlobe(canvas, {
          devicePixelRatio: dpr,
          width: width * dpr,
          height: width * dpr,
          phi: phi,
          theta: theta,
          dark: isDark ? 1 : 0,
          diffuse: isDark ? 1.35 : 0.45,
          mapSamples: 16000,
          mapBrightness: isDark ? 5.8 : 1.25,
          baseColor: isDark ? [0.22, 0.24, 0.34] : [1, 1, 1],
          markerColor: hubColor,
          glowColor: glowPalette(isDark),
          markers: buildMarkers(0.088, homeColor),
          onRender: function (state) {
            if (!visible || document.hidden) return;
            if (flying) {
              var cur = ((phi + dragSpring) % TWO_PI + TWO_PI) % TWO_PI;
              var diff = ((homePhi - cur + Math.PI * 3) % TWO_PI) - Math.PI;
              phi += diff * 0.1;
              dragDelta *= 0.84;
              dragSpring *= 0.84;
              theta += (homeTheta - theta) * 0.1;
              if (Math.abs(diff) < 0.004 && Math.abs(dragSpring) < 0.004) {
                phi = homePhi;
                theta = homeTheta;
                dragDelta = 0;
                dragSpring = 0;
                flying = false;
              }
            } else {
              if (pointerX === null && !reducedMotion.matches) phi += 0.0028;
              dragSpring += (dragDelta - dragSpring) * 0.08;
            }
            if (!reducedMotion.matches) pulseT += 0.045;
            flare *= 0.94;
            var breathe = reducedMotion.matches ? 0 : Math.sin(pulseT) * 0.014;
            state.phi = phi + dragSpring;
            state.theta = theta;
            state.width = width * dpr;
            state.height = width * dpr;
            state.markers = buildMarkers(0.082 + breathe + flare * 0.045, homeColor);
          }
        });
        wrap.classList.add("is-ready");
      } catch (e) {
        // WebGL unavailable: static CSS dot-grid backdrop remains intact
      }
    }

    function flyHome() {
      flying = true;
      flare = 1;
      if (coordBtn) {
        coordBtn.classList.remove("is-pinging");
        void coordBtn.offsetWidth;
        coordBtn.classList.add("is-pinging");
      }
    }

    canvas.addEventListener("pointerdown", function (e) {
      flying = false;
      pointerX = e.clientX - dragDelta * 260;
      wrap.classList.add("is-dragging");
    });
    window.addEventListener("pointerup", function () {
      pointerX = null;
      wrap.classList.remove("is-dragging");
    });
    window.addEventListener("pointermove", function (e) {
      if (pointerX !== null) dragDelta = (e.clientX - pointerX) / 260;
    }, { passive: true });
    canvas.addEventListener("dblclick", flyHome);
    if (coordBtn) coordBtn.addEventListener("click", flyHome);

    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (entries) {
        visible = entries[entries.length - 1].isIntersecting;
      }).observe(wrap);
    }

    if ("ResizeObserver" in window) {
      new ResizeObserver(function () {
        var nextW = Math.max(280, Math.round(wrap.clientWidth));
        if (Math.abs(nextW - width) > 8) mountGlobe();
      }).observe(wrap);
    }

    new MutationObserver(function () {
      mountGlobe();
    }).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-darkmode"]
    });

    mountGlobe();
  }
})();
