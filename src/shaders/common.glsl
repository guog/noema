precision highp float;
precision highp int;
precision highp sampler2D;

const float TAU = 6.28318530718;
const float PI = 3.14159265359;

uniform float uTime;
uniform float uFlow;
uniform vec4 uForm;     // resting, receptive, reasoning, expressive
uniform vec4 uMotion;   // attack, delayed attack, separation, interruption
uniform vec4 uGaze;     // turn x/y, hover, pressure
uniform vec2 uTouch;
uniform vec4 uRipple[4];
uniform float uBirth;
uniform float uPower;
uniform float uRadius;
uniform float uPixels;
uniform vec2 uScreen;

mat2 rot(float a) { float c=cos(a), s=sin(a); return mat2(c,s,-s,c); }
float sat(float a) { return clamp(a,0.,1.); }
float sq(float a) { return a*a; }
float bell(float x) { return exp(-x*x); }
float knotPhase(float t) { return .99*t+.68*sin(t*.85)+.9; }
float hash(float f) {
    vec3 p = fract(vec3(f)*vec3(.1031,.1030,.0973));
    p += dot(p, p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
}
vec3 hash3(float f) {
    vec3 p = fract(vec3(f)*vec3(.1031,.1030,.0973));
    p += dot(p, p.yzx+33.33);
    return fract((p.xxy+p.yzz)*p.zyx);
}
vec4 project(vec3 p) {
    return vec4(p.xy,-p.z*0.62,1.-p.z*.215);
}
vec2 screenPos(vec3 p) {
    return p.xy/(1.-p.z*.215);
}
float pressField(vec2 p) {
    vec2 d=(p-uTouch)/uRadius;
    return exp(-dot(d,d)*7.);
}
