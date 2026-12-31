out vec3 vWorld;
out vec3 vNormal;
out vec2 vUV;
flat out float vBud;

void main() {
    int cols=int(uGrid.x)+1;
    vec2 uv=vec2(gl_VertexID%cols,gl_VertexID/cols)/uGrid;
    vUV=uv;
    vBud=float(gl_InstanceID);
    vec3 p, n;
    if (gl_InstanceID==0) {
        vec2 stepSize=1./uGrid;
        p=readSkin(uv);
        vec2 at=uv;
        if (uForm.z<.01) at.y=clamp(at.y,stepSize.y,1.-stepSize.y);
        vec3 du=readSkin(at+vec2(stepSize.x,0.))-readSkin(at-vec2(stepSize.x,0.));
        vec3 dv=readSkin(at+vec2(0.,stepSize.y))-readSkin(at-vec2(0.,stepSize.y));
        n=cross(du,dv);
    } else {
        vec3 origin,center;
        float size;
        bud(vBud,origin,center,size);
        float u=uv.x*TAU, v=(uv.y-.5)*PI;
        n=vec3(cos(u)*cos(v),sin(u)*cos(v),sin(v));
        vec3 axis=normalize(center-origin+vec3(.00001));
        p=center+size*(n + axis*(.36-.26*dot(n,axis))*dot(n,axis));
        n-=.32*axis*dot(n,axis);
    }
    vWorld=p;
    vNormal=normalize(n+vec3(1.e-10));
    gl_Position=project(p);
}
