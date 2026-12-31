layout(location=0) out vec4 surface;
layout(location=1) out vec4 core;
uniform vec2 uGrid;
uniform sampler2D uPreviousSkin;
uniform sampler2D uPreviousRail;
uniform float uInertia;
void main() {
    Shape form = sampleShape((gl_FragCoord.xy-.5)/uGrid);
    surface=vec4(form.p,1.);
    vec3 offset=vec3(.0);
    if(uInertia>0.) {
        ivec2 cell=ivec2(gl_FragCoord.xy);
        vec3 last=texelFetch(uPreviousSkin,cell,0).xyz;
        vec3 anchor=texelFetch(uPreviousRail,cell,0).xyz;
        offset=(anchor-form.rail+.64*(last-form.p))*uInertia;
        offset*=min(1.,.19*uRadius/max(.00001,length(offset)));
    }
    core=vec4(form.rail+offset,1.);
}
