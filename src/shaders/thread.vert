uniform int uLayer; // 0 interior, 1 surface, 2 arrival, 3 tethers, +4 light motes
uniform float uSteps;
uniform float uDensity;
out vec3 vLight;
out vec2 vStroke;
out float vBand;

vec3 trace(float x, float id, vec3 rng, vec3 lane, float group, float splay) {
    float t=uFlow;
    float phase=group*2.4+uTime*.15;
    float a=x+lane.x+.027*sin(.47*t+phase)+.03*rng.z;
    float alpha=TAU*a;
    float strand = .134*sin(alpha*2.+phase+.32*t)+.052*sin(3.*alpha-.29*t+3.6*lane.z);
    float b=.5 + .25*sin(phase+.12*t) + strand;
    b += (.029+.036*lane.y)*splay*(1.+.62*sin(alpha*2.+lane.y*TAU+t*.83));
    b += .016*sin(4.*alpha+t*.57+id*.25);
    b = .5+(b-.5)/(1.+sq(b-.5)*.72);
    b = mix(b,.5+strand*1.07+.28*sin(phase+splay*.23+.6*t+alpha),uForm.z);
    Shape path=readShape(vec2(a,b));
    float depth=.43+.42*lane.z+.081*splay+.042*sin(3.*alpha+phase+.42*t);
    depth+=.081*sin(alpha*2.+t*.71+id*.38);
    if(uLayer==1 || uLayer==5) depth=1.01+.016*splay+.019*sin(3.*alpha+.47*uTime+phase);
    vec3 p=mix(path.rail,path.p,depth);
    float bend = .28*sin(.7*t+group*1.42);
    vec3 offset = vec3(sin(2.*alpha+bend),cos(2.*alpha+.71*t+phase),sin(alpha-phase));
    p+= (1.-depth)*offset*uRadius*(.052+.083*uMotion.y);
    float pull = pressField(screenPos(p))*uGaze.w;
    vec2 hit=uTouch*(1.-p.z*.215);
    if(pull>.0001) p.xy=hit+rot(2.4*pull)*(p.xy-hit)*(1.-pull*.82);
    p.z+=pull*.058;
    if(uBirth<.91) {
        float arrive = smoothstep(-.22,.57,uBirth-.26*rng.x);
        float theta=alpha+lane.y*TAU+1.7*(1.-arrive)+.28*sin(2.*alpha+uBirth*9.);
        float radius=.69+.28*lane.x+.145*sin(3.*alpha+rng.y*.3);
        vec3 spawn = vec3(cos(theta),sin(theta),0.)*radius;
        spawn.z=-.55-.96*rng.y;
        p=mix(spawn,p,arrive);
        p.xy=rot((1.-arrive)*2.34)*p.xy;
    }
    return p;
}

vec3 tether(float x, float id, vec3 rng) {
    float which=mod(id,2.)+1.;
    vec3 start, end;
    float size;
    bud(which,start,end,size);
    vec3 perp=normalize(vec3(start.y,-start.x,.22));
    vec3 p=mix(start,end,x);
    p+=sin(PI*x)*perp*((rng.y-.5)*.044+.013*sin(uFlow*2.+x*3.));
    p.z+=.038*sin(PI*x+rng.z*3.)*(1.-x);
    return p;
}

void main() {
    bool mote=uLayer>=4;
    float x=float(gl_VertexID/2)/uSteps;
    float side=float(gl_VertexID%2)*2.-1.;
    float id=float(gl_InstanceID)+(uLayer==1?37.:.0);
    vec3 speck=hash3(float(gl_VertexID)+174.26);
    if(mote) {
        id=mod(float(gl_VertexID),225.);
        x=fract(speck.x+uFlow*(.041+.057*speck.z));
    }
    float group=mod(id,15.);
    vec3 rng=hash3(id+13.2);
    vec3 lane=hash3(group+51.7);
    float splay=rng.x*2.-1.;
    vec3 p,pn;
    if(uLayer==3) {
        p=tether(x,id,rng);
        pn=tether(x+1./uSteps,id,rng);
    } else {
        p=trace(x,id,rng,lane,group,splay);
        if(!mote) pn=trace(x+1./uSteps,id,rng,lane,group,splay);
    }
    float angle=x*TAU;
    float head = angle*(1.+floor(2.*lane.y)) - uFlow*(.76+.55*lane.y) + lane.z*TAU + rng.x*.6;
    float packet=pow(max(0.,cos(head)),14.);
    float cluster=pow(max(0.,cos(2.*angle+group*2.5-uTime*.37)),4.);
    float activity=.42+.58*sq(sin(3.*angle+lane.x*9.+uFlow*.61+rng.y));
    vec3 violet=vec3(.41,.064,1.44);
    vec3 blue=vec3(.032,.28,1.62);
    vec3 color=mix(blue,violet,.5+.5*sin(2.*angle+group*1.9-.38*uTime));
    color=mix(color,vec3(.92,1.23,1.68),sq(rng.y)*.43+packet*.26);
    float light=(.059+.185*cluster+.72*packet)*activity*(.34+.97*rng.z);
    light*=.95+.27*uForm.z+.42*uMotion.x;
    light*=.36+.76*smoothstep(-.34,.25,p.z);
    light*=1.+4.1*uGaze.w*pressField(screenPos(p));
    if(uLayer==1) {
        light=(.048+.29*packet+.33*cluster)*(.36+.78*rng.z)*(.25+.75*activity);
        light*=.52+.48*cos(3.*angle+lane.z*TAU+.54*uFlow);
        color=mix(color,vec3(.82,1.13,1.75),.46);
    }
    if (uLayer==3) {
        light=.3+.26*sin(12.*x-uFlow*3.+rng.z);
        color=mix(color,vec3(.82,.93,1.45),.32);
    }
    float arrival=smoothstep(.38,.69,uBirth);
    if(uLayer==2 || uLayer==6) {
        float fade=1.-smoothstep(.62,.98,length(screenPos(p)));
        float streak=pow(max(0.,cos(angle+lane.y*TAU-uBirth*8.)),4.);
        light*= (1.-arrival)*smoothstep(0.,.13,uBirth)*fade*(.72+9.35*streak);
    } else {
        light*=arrival*(1.+1.7*(1.-smoothstep(.62,.94,uBirth)));
    }

    float defocus=1.-smoothstep(-.39,.14,p.z);
    if(mote) {
        float flare=pow(max(0.,sin(uTime*(.71+speck.y)+speck.x*51.)),6.);
        float hot=pow(speck.z,19.)*flare;
        float gain=1.+.7*uMotion.x+.6*uForm.z;
        vStroke=vec2(-3.,hot);
        vBand=defocus;
        vLight=mix(color,vec3(1.24,1.38,1.57),.42*speck.z)*gain*light
                 *(.5+flare*3.7+hot*18.)*(1.-.67*defocus);
        gl_PointSize=max(2.,(2.6+speck.y*2.+6.*hot+defocus*3.)*uPixels/1000.);
        gl_Position=project(p);
        return;
    }
    float width=(.68+.49*rng.x+packet*.34+defocus*.68)*max(.84,uPixels/1120.);
    vec2 direction=normalize(screenPos(pn)-screenPos(p)+vec2(1.e-8));
    gl_Position=project(p);
    gl_Position.xy+=side*vec2(-direction.y,direction.x)*width*(2./uPixels)*gl_Position.w;
    vStroke=vec2(side,width);
    vLight=color*light*uDensity/(1.+defocus*1.36);
    vBand=head;
}
