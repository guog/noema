in vec3 vWorld;
in vec3 vNormal;
in vec2 vUV;
flat in float vBud;
uniform sampler2D uInterior;
uniform bool uInner;
out vec4 frag;

// Long softboxes and narrow strip lights reflected in the film. The gradient
// extends beyond white, leaving a bright core in each specular highlight.
float strip(vec3 r, vec3 axis, vec3 along, float width, float span) {
    float x=dot(r,axis), y=dot(r,along);
    return bell(x/width)*bell(y/span);
}

vec3 studio(vec3 r) {
    vec3 l = vec3(0.006,0.01,0.03);
    float north=sat(dot(r,vec3(-.39,.81,.44)));
    float south=sat(dot(r,vec3(.41,-.72,-.56)));
    float left=sat(dot(r,vec3(-.86,-.3,.41)));
    float east=sat(dot(r,vec3(.79,.44,.43)));
    l += vec3(1.65,1.72,1.95)*pow(north,12.);
    l += vec3(.2,.36,1.55)*pow(south,9.);
    l += vec3(.31,.69,2.)*pow(left,12.);
    l += vec3(.92,.52,1.63)*pow(east,10.);

    vec3 a=vec3(.695,.581,-.423);
    vec3 b=vec3(-.606,.164,-.778);
    float band=strip(r,a,b,.14,.71);
    float white=strip(r,a,b,.026,.64);
    l += vec3(1.75,1.86,2.24)*(1.52*band+6.5*white)*smoothstep(-.4,.3,r.y-r.x);
    float fine=dot(r,a);
    l += vec3(1.45,1.94,3.2)*bell((fine-.128)/.018)*sat(r.y-r.x);
    l += vec3(4.8,2.7,6.1)*strip(r,vec3(-.35,.912,.21),vec3(.11,-.17,.98),.058,.86)*sat(r.x);
    l += vec3(.98,1.8,3.63)*strip(r,vec3(.24,.925,-.284),vec3(.72,-.36,-.6),.032,.87)*sat(-r.x);
    l += vec3(1.84,1.8,2.4)*bell((r.z+.49)/.052)*smoothstep(.28,.94,-r.y);
    return l * (1.25+.55*r.y);
}

vec3 film(float c, float phase) {
    vec3 spectral = .5+.5*cos((c*12.5+phase)+vec3(0.,1.85,3.22));
    return mix(vec3(.72,.84,1.),vec3(.24,.28,.5)+spectral*vec3(.9,.67,.88),.61);
}

void main() {
    vec3 n=normalize(vNormal);
    vec3 view=normalize(vec3(0.,0.,4.651)-vWorld);
    if(dot(n,view)<0.) n=-n;
    float z=sat(dot(view,n));
    float rim=1.-z;
    vec3 r=reflect(-view,n);
    float axis=dot(vWorld,vec3(4.6,-4.3,3.7))+.62*sin(vWorld.y*8.+uTime*.4);
    float phase=axis+.54*sin(dot(n,vec3(3.,3.7,.8))-uTime*.62);
    vec3 color=film(z,phase);
    vec3 reflected=studio(r);
    float veins=TAU*(vUV.y*4.+2.*vUV.x)+2.67*sin(vUV.x*TAU*2.+uFlow*.45)
                +.85*sin(vUV.x*TAU*3.-uTime*.41)+.33*uTime;
    float vein=bell(sin(veins)*5.);
    float edge=pow(rim,3.4);
    float shell=smoothstep(.42,.94,uBirth);
    if(uInner) {
        vec3 layer=vec3(.0015,.002,.01)+vec3(.023,.026,.106)*sq(rim);
        layer += color*reflected*(.006+.08*edge);
        layer += color*vec3(.15,.24,.52)*vein*(.064+.12*rim);
        frag=vec4(layer*shell,1.);
        return;
    }

    vec2 uv=gl_FragCoord.xy/uPixels;
    vec2 bend=n.xy*(.019+.037*z)*mix(1.,.36,uForm.z);
    bend *= vBud>.5 ? .13 : 1.;
    vec2 bent=uv-bend;
    vec3 glass=texture(uInterior,bent).rgb;
    glass.r=texture(uInterior,bent-bend*.039).r;
    glass.b=texture(uInterior,bent+bend*.048).b;
    vec3 clear=texture(uInterior,uv).rgb;
    vec3 inside=mix(clear,glass,.73*shell);

    float fresnel=.066+.57*pow(rim,2.68);
    vec3 reflection=reflected*mix(color,vec3(.95,.96,1.),.27)*fresnel;

    // Long silver bands are stretched with the membrane. Fine striations
    // fade out before they become smaller than one pixel on a grazing surface.
    vec2 st=vUV*TAU;
    float warp=st.y*2.+.86*sin(2.*st.x+.4*sin(st.y)+.24*uTime)
                +1.47*sin(st.x-.24*uTime)+.17*sin(5.*st.x+st.y+.41*uTime)
                +.48*sin(1.7*phase)+.28*uTime;
    float cape=sin(warp);
    float grad=max(fwidth(warp),.002);
    float fine=1.-smoothstep(.025,.34,grad);
    float light=sat(.54+.39*dot(n,vec3(-.58,.66,.45))+.28*sin(st.x*3.+st.y-uTime*.63));
    float silk=bell(cape*3.3)*(.4+light);
    float ribbon=bell((cape-.12)*13.)*fine;
    float thread=cos(81.*warp+14.*sin(warp)+3.*sin(phase+warp));
    float grooves=(.5+.5*thread)*(1.-smoothstep(.013,.037,grad));
    float strand=bell((cape+.34)*46.)*(1.-smoothstep(.05,.12,grad));
    vec3 pearl=mix(vec3(.74,.78,1.),color,.62);
    vec3 body=vec3(.004,.005,.023)+.007*color;
    body+=vec3(.007,.011,.044)*(.5+.5*sin(axis+2.2*n.y));
    body+=vec3(.032,.043,.073)*pow(max(0.,dot(n,vec3(-.54,.71,.45))),5.);
    body+=color*vec3(.042,.052,.135)*vein*(.12+rim);
    body+=pearl*(.107*silk+.28*ribbon+.19*strand+.137*grooves*silk)*light;
    body+=color*vec3(.015,.023,.07)*bell(sin(phase*2.+warp)*3.);
    float incidence=max(0.,1.-sqrt(z*z+.004));
    float boundary=pow(incidence,4.6);
    vec3 contour = color*(vec3(.36,.47,.94)*boundary + vec3(.98,1.15,1.72)*pow(incidence,8.));
    float contact = pressField(screenPos(vWorld));
    vec3 charge = vec3(.13,.24,.65)*contact*(.085*uGaze.z+uGaze.w*.46);
    charge+=vec3(.82,1.01,1.86)*pow(contact,12.)*uGaze.w;
    vec3 surface = reflection+body+contour+charge;
    vec3 result = inside*vec3(.79,.82,.75)*(1.-shell*sat(.05+.72*edge+dot(reflection,vec3(.12))))+surface*shell;
    frag=vec4(result,1.-gl_FragCoord.z);
}
