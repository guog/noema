// A periodic two-parameter skin. Each point stores its own interior rail so
// threads bend with the skin through changes in topology and depth.
struct Shape { vec3 p; vec3 rail; };
uniform float uWave[16];

float speech(float distanceFromSource) {
    float sampleAt=sat(distanceFromSource)*14.999;
    int i=int(sampleAt);
    float f=fract(sampleAt);
    float a=uWave[max(0,i-1)], b=uWave[i], c=uWave[i+1], d=uWave[min(15,i+2)];
    return sat(b+.5*f*((c-a)+f*((2.*a-5.*b+4.*c-d)+f*(3.*(b-c)+d-a))));
}

vec3 around(float u) { return vec3(cos(u),sin(u),0.); }
vec3 orient(vec3 p, vec3 a) {
    p.yz = rot(a.x)*p.yz;
    p.xz = rot(a.y)*p.xz;
    p.xy = rot(a.z)*p.xy;
    return p;
}
vec3 ball(float u, float v) {
    float r = cos(.5*v);
    return vec3(r*cos(u),r*sin(u),sin(.5*v));
}

// A broad fold with a much finer tension line on its trailing edge.
Shape resting(float a, float b, float t) {
    float breath = sin(t*1.29+.44*sin(t*.57))+.28*sin(t*2.1);
    float u = a + .52*sin(b+.31*t)+.42*sin(.5*b) + .14*sin(2.*a-b+.43*t);
    vec3 q = ball(u,b);
    float fold = dot(q,vec3(2.3,-3.35,1.55)) + 1.22*sin(2.5*q.z+1.4*q.x+.41*t) - .38*t;
    float backbone = sin(3.15*q.x+1.95*q.z+.56*t)*cos(2.5*q.y-.34*t);
    float secondary = sin(5.8*q.z+1.9*q.y+1.15*sin(4.6*q.x+.54*t)+t*.49);
    float edge = bell(3.5*sin(fold*.5+.27));
    float radius = .945+uPower*(.09*sin(fold)+.107*backbone+.042*secondary-.042*edge+.023*breath);
    vec3 p = q*radius;
    p.xy += uPower*vec2(.062*sin(3.4*q.z+.38*t),.033*cos(3.2*q.x-.41*t));
    p.xz = rot(.2*q.y+.14*sin(t*.37+q.y*2.))*p.xz;
    vec3 angle = vec3(-.84+.22*sin(t*.16),.48+.23*cos(t*.21),.21+.56*sin(t*.18)+.13*sin(t*.28));
    vec3 rail = around(a+.34*sin(b))*vec3(.26,.32,.12);
    return Shape(orient(p,angle), orient(rail,angle));
}

Shape receptive(float a, float b, float t) {
    float e = uMotion.x;
    float u = a+.23*sin(b+.48*t)+.14*sin(2.*a+.6*t)+.23*cos(.31*t);
    float r = pow(max(cos(.5*b),0.),1.42);
    float flutes = (sin(5.*u+.54*t+.94*r)+.42*sin(3.*u-.74*t)+.22*sin(8.*u+.52*t))*(.28+.72*uPower);
    float rim = r*r*r;
    float depth = .88*rim-.46 + (.126+.047*e)*flutes*rim;
    float lip = (.21+.18*(1.-r))*sin(b);
    float d = (.895 + .09*flutes*rim+.06*sin(2.*u-.3*t))*r;
    float arrived = speech(1.-r);
    float wave = sin(12.*r+uFlow*4.8);
    d += .04*e*rim + .016*wave*r + .022*arrived*r;
    float z = depth + lip + uPower*(.024*wave*r-.136*arrived*(1.-r)-.046*e);
    vec3 p = vec3(around(u+.48*(1.-r)).xy*d, z);
    p.y += .075*r*r-.148;
    vec3 rail = vec3(around(u).xy*r*.78, depth-.012);
    vec3 angle = vec3(-.67+.08*sin(t*.55),-.22+.13*cos(t*.36),-.21+.085*sin(t*.5));
    return Shape(orient(p,angle), orient(rail,angle));
}

// A simple ring first draws itself out of the bowl. Its second, reverse
// winding then grows through the ring to create three over/under crossings.
vec3 loopPath(float u, float t, float fold) {
    float phase=knotPhase(t);
    float slow=sin(2.*u-.46*t);
    float major=mix(.69,.274,fold)+.021*slow*uPower;
    float loop=(.544+.034*sin(t*1.26+u)+.018*sin(t*.86+2.*u))*fold;
    float height=-(.25+.086*uPower)*sin(3.*u-phase)+.066*sin(2.*u+t*1.3);
    return around(u)*major+around(phase-2.*u)*loop+vec3(.0,.0,fold*height);
}

Shape reasoning(float a, float b, float t) {
    float fold=smoothstep(.22,.87,uForm.z);
    float u=a+.029*sin(3.*a-knotPhase(t));
    vec3 center=loopPath(u,t,fold);
    vec3 tangent=normalize(loopPath(u+.006,t,fold)-loopPath(u-.006,t,fold));
    vec3 normal=cross(tangent,vec3(.0,.0,1.));
    vec3 side=mix(around(u),normal,smoothstep(.46,.85,fold));
    vec3 up=mix(vec3(.0,.0,1.),cross(normal,tangent),smoothstep(.46,.85,fold));
    float twist=3.*u-.76*uFlow+.42*sin(3.*u+t);
    float v=b+.18*sin(b*2.-u);
    float tube=mix(.29,.178,fold)+(.036*cos(3.*u-1.37*t)+.02*sin(5.*u+t*2.))*uPower;
    tube+=.014*cos(b*3.+u*2.-t*2.);
    float ridge=1.+.094*sin(2.*v+twist);
    vec3 p=center+tube*ridge*(side*cos(v)+up*sin(v)*1.18);
    vec3 angle=vec3(mix(-.65,.31*sin(t*.79),fold),.34*cos(t*.68),.17*sin(t*.31));
    return Shape(orient(p,angle),orient(center,angle));
}

Shape expressive(float a, float b, float t) {
    vec3 q = ball(a+.26*sin(2.*b+.5*t),b);
    q.yz = rot(-.61)*q.yz;
    q.xz = rot(.42)*q.xz;
    float x = q.x, d = sqrt(x*x+.009);
    float syllable = uMotion.x, echo = uMotion.y;
    float wavefront = speech(d*.96+.034*x-.043);
    float phase = 15.4*d-5.9*t+1.18*sin(t*2.4)+.74*q.z;
    float wave = sin(phase)+.23*sin(2.*phase-.55);
    float center = bell(x*3.65);
    float y = .359+.137*center+(.064+.094*wavefront)*wave*uPower + .09*syllable*center;
    y += .153*wavefront*uPower;
    vec3 p = vec3(x*(.924+.113*echo),q.y*y,q.z*(.413+.078*wave+.142*center+.079*wavefront));
    p.y += .066*sin(5.3*x-2.26*t)+.038*sin(8.7*x+1.65*t);
    p.yz = rot(.36*sin(3.85*x+t*2.)+.33*x)*p.yz;
    p.z += .09*cos(5.*x-1.5*t);
    vec3 rail = vec3(x*.82,.08*sin(5.3*x-2.26*t),.0);
    float tilt = -.093+.075*sin(t*.73);
    p.xy = rot(tilt)*p.xy;
    rail.xy = rot(tilt)*rail.xy;
    return Shape(p,rail);
}

void deform(inout vec3 p, float torque) {
    float power = uPower;
    float t = uTime;
    p.xz = rot(torque*uGaze.x*.26 - .16*uMotion.w)*p.xz;
    p.yz = rot(torque*uGaze.y*.23 + .24*uMotion.w)*p.yz;
    p.xy *= 1.-uMotion.w*vec2(.22,.31);
    float inhale=1.+.091*bell((uBirth-.82)*12.)*smoothstep(0.,.12,1.-uBirth);
    p *= uRadius*inhale*(.55+.45*smoothstep(.03,.88,uBirth))*(1.+uGaze.z*.027);
    p.y += .014*sin(t*.77)+.005*sin(t*1.83);
    float face = smoothstep(-.13,.18,p.z);
    vec2 pos = screenPos(p);
    float pressure = pressField(pos);
    float height = -.032*pressure*uGaze.z - .11*uGaze.w*pressure;
    for (int i=0;i<4;i++) {
        vec4 ring = uRipple[i];
        if(ring.w>0. && ring.z<1.8) {
            float distanceToHit = length(pos-ring.xy)/uRadius;
            float wave = distanceToHit - ring.z*1.42;
            height += .036*ring.w*exp(-ring.z*2.05)*cos(22.*wave)*bell(wave*3.55);
        }
    }
    p += (vec3(normalize(p.xy+vec2(.0001))*.39,1.)*height*face)*power;
}

Shape sampleShape(vec2 uv) {
    float a=TAU*uv.x, b=TAU*(uv.y-.5), t=uTime;
    Shape body = Shape(vec3(0.),vec3(0.));
    if(uForm.x>.0) {
        Shape rest = resting(a,b,t);
        body.p += rest.p*uForm.x;
        body.rail += rest.rail*uForm.x;
    }
    if(uForm.y>.0) {
        Shape listen = receptive(a,b,t);
        body.p += listen.p*uForm.y;
        body.rail += listen.rail*uForm.y;
    }
    if(uForm.z>.0) {
        Shape think = reasoning(a,b,t);
        body.p += think.p*uForm.z;
        body.rail += think.rail*uForm.z;
    }
    if(uForm.w>.0) {
        Shape speak = expressive(a,b,t);
        body.p += speak.p*uForm.w;
        body.rail += speak.rail*uForm.w;
    }
    deform(body.p,1.);
    deform(body.rail,.75);
    return body;
}
