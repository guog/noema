uniform sampler2D uSource;
uniform vec2 uFootprint;
uniform bool uFirst;
in vec2 vUV;
out vec4 frag;
void main(){
    vec2 x=vec2(uFootprint.x,0.),y=vec2(0.,uFootprint.y);
    vec3 s=texture(uSource,vUV).rgb*4.;
    s+=2.*(texture(uSource,vUV+x).rgb+texture(uSource,vUV-x).rgb
            +texture(uSource,vUV+y).rgb+texture(uSource,vUV-y).rgb);
    s+=texture(uSource,vUV+x+y).rgb+texture(uSource,vUV-x-y).rgb;
    s+=texture(uSource,vUV+x-y).rgb+texture(uSource,vUV-x+y).rgb;
    s*=.0625;
    if(uFirst) {
        float peak=max(max(s.r,s.g),s.b);
        s*=smoothstep(.25,.98,peak)*.945+.055;
    }
    frag=vec4(s,1.);
}
