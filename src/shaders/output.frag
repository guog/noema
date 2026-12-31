in vec2 vUV;
uniform sampler2D uArt;
uniform sampler2D uGlow0;
uniform sampler2D uGlow1;
uniform sampler2D uGlow2;
uniform sampler2D uGlow3;
uniform vec3 uFrame;
out vec4 frag;

vec3 filmic(vec3 a) {
    a=max(a,vec3(.0));
    a = a * mix(vec3(.36),vec3(1.19),smoothstep(vec3(.0),vec3(.52),a));
    return clamp((a*(2.51*a+.03))/(a*(2.43*a+.59)+.14),0.,1.);
}
float dither(vec2 p) {
    return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));
}
float mote(vec2 p,float frequency,float t) {
    p=rot(.42)*p;
    vec2 cell=p*frequency+vec2(t*.036,t*.023);
    vec2 grid=floor(cell);
    float seed=fract(437.4521*fract(dot(grid,vec2(.12791,.28257))));
    vec2 center=vec2(.19+.62*fract(17.24*seed),.17+.66*fract(76.81*seed));
    vec2 d=(fract(cell)-center)*uScreen.y/frequency*.4;
    float radius=.35+1.4*fract(seed*89.);
    return exp(-dot(d,d)/sq(radius))*smoothstep(.83,1.,seed)*(.56+.44*sin(t*.61+seed*52.));
}

// Alpha holds the view depth of the first surface. This preserves shadows
// underneath a crossing without tinting the background or its light motes.
float obstruction(vec2 uv,vec2 offset,float z) {
    return smoothstep(.02,.086,texture(uArt,uv+offset).a-z);
}
vec3 resolve(vec2 uv) {
    vec4 center=texture(uArt,uv);
    float stepSize=max(.42/uPixels,.29/min(uScreen.x,uScreen.y)/uFrame.z);
    vec2 h=vec2(stepSize,stepSize),v=vec2(-h.x,h.y);
    vec4 a=texture(uArt,uv+h), b=texture(uArt,uv-h);
    vec4 c=texture(uArt,uv+v), d=texture(uArt,uv-v);
    float delta=max(abs(a.a-b.a),abs(c.a-d.a));
    vec3 color=mix(center.rgb,(a.rgb+b.rgb+c.rgb+d.rgb)*.25,.43+.5*smoothstep(.015,.18,delta));
    float z=center.a;
    if(z>.15) {
        float occ=obstruction(uv,vec2(.016,.006),z)+obstruction(uv,vec2(-.016,-.006),z)
                 +obstruction(uv,vec2(-.006,.016),z)+obstruction(uv,vec2(.006,-.016),z);
        occ+=.53*(obstruction(uv,vec2(.021,.027),z)+obstruction(uv,vec2(-.021,-.027),z)
                 +obstruction(uv,vec2(-.027,.021),z)+obstruction(uv,vec2(.027,-.021),z));
        color*=exp(-.143*occ);
    }
    return color;
}
void main() {
    vec2 p=((vUV*2.-1.)*uScreen/min(uScreen.x,uScreen.y)-uFrame.xy)/uFrame.z;
    float d=length(p);
    float a=uMotion.x+.27*uForm.z;
    float front=bell((d-uRadius-.13*sin(uFlow*1.3))/.23)*a;
    float pulse=sq(.5+.5*cos(d*14.-uTime*5.9))*(.16+.86*uMotion.y);
    front+=uForm.w*pulse*bell((d-.79)/.52);
    for(int i=0; i<4; i++){
        vec4 event=uRipple[i];
        if(event.w>.5&&event.z<1.7) {
            float wave=length(p-event.xy)-event.z*.98;
            front+=.43*event.w*bell(wave*6.)*exp(-event.z*1.75);
        }
    }
    vec2 q=p+vec2(.043,-.026)*sin(4.*p.yx+uTime*.28)*front;
    vec3 space=vec3(.007,.01,.022);
    float haze=exp(-dot(p,p)*1.27);
    vec2 left=q+vec2(.31,-.13);
    vec2 right=q-vec2(.33,-.054);
    space+=vec3(.007,.023,.064)*exp(-dot(left,left)*2.3);
    space+=vec3(.036,.013,.063)*exp(-dot(right,right)*2.5);
    space+=vec3(.014,.014,.037)*haze;
    space+=vec3(.024,.021,.055)*front;
    space+=vec3(.024,.015,.044)*haze*(uGaze.w+.44*uForm.z);
    space*=.75+.25*smoothstep(.02,.82,uBirth);
    float dust=mote(q,15.,uTime)+.38*mote(q,27.,-uTime*.6);
    space+=vec3(.63,.72,1.)*dust*haze*.28;
    vec3 c=vec3(0.);
    vec2 uv=p*.5+.5;
    if(max(abs(p.x),abs(p.y))<1.) {
        c=resolve(uv);
        vec3 bloom=texture(uGlow0,uv).rgb*.058+texture(uGlow1,uv).rgb*.063+
            texture(uGlow2,uv).rgb*.082+texture(uGlow3,uv).rgb*.122;
        c+=bloom*(1.-smoothstep(.89,1.,max(abs(p.x),abs(p.y))));
    }
    vec3 lit=pow(filmic(c*.8),vec3(1./2.2));
    lit=mix(lit,vec3(dot(lit,vec3(.24,.60,.16))),.135);
    vec3 finalColor=space*(1.-lit)+lit;
    finalColor+=(dither(gl_FragCoord.xy)-.5)*.008;
    frag=vec4(finalColor,1.);
}
