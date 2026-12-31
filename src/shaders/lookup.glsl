uniform vec2 uGrid;
#ifdef LATTICE
struct Shape { vec3 p; vec3 rail; };
uniform sampler2D uSurface;
uniform sampler2D uRail;
vec2 texel(vec2 uv) {
    return (uv*uGrid+.5)/(uGrid+vec2(0.,1.));
}
Shape readShape(vec2 uv) {
    uv = texel(fract(uv));
    return Shape(textureLod(uSurface,uv,0.).xyz,textureLod(uRail,uv,0.).xyz);
}
vec3 readSkin(vec2 uv) {
    uv.y = uForm.z>.999 ? fract(uv.y) : clamp(uv.y,.0,1.);
    return textureLod(uSurface,texel(uv),0.).xyz;
}
#else
Shape readShape(vec2 uv) { return sampleShape(fract(uv)); }
vec3 readSkin(vec2 uv) {
    uv.y = uForm.z>.999 ? fract(uv.y) : clamp(uv.y,.0,1.);
    return sampleShape(uv).p;
}
#endif

// Small lobes cleave from the tips of the knot; thin strands retain tension.
void bud(float id, out vec3 origin, out vec3 center, out float size) {
    float side = id<1.5 ? 1. : -1.;
    float amount = smoothstep(.035,1.,uMotion.z*(id<1.5?1.24:1.));
    origin = readShape(vec2((id-1.+knotPhase(uTime)/TAU)/3.,.5)).rail;
    vec2 d = normalize(origin.xy+vec2(.00002));
    float dist = (.239+.033*sin(uTime*2.+id*6.)) * amount;
    center = origin + vec3(rot(side*(.43+.37*cos(uTime*1.92)))*d,.28*side)*dist;
    size = (.052-.013*(id-1.))*amount*(1.+.09*sin(uTime*3.+id));
}
