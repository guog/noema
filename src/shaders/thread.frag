in vec3 vLight;
in vec2 vStroke;
in float vBand;
out vec4 frag;
void main(){
    if(vStroke.x < -2.) {
        vec2 p=gl_PointCoord*2.-1.;
        float r2=dot(p,p);
        float point=exp(-r2*(10.-6.*vBand+14.*vStroke.y));
        float haze=exp(-r2*3.8);
        frag=vec4(vLight*(point+.18*haze),1.);
        return;
    }
    float w=1.-smoothstep(.0,1.,abs(vStroke.x));
    float glint=pow(max(0.,cos(vBand*17.)),12.);
    frag=vec4(vLight*w*(.84+.52*glint),1.);
}
