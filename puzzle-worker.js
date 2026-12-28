// Layout and scoring run away from pointer events. Send the geometry first
// so the player can start while the exhaustive search finishes.
importScripts(...['engine.js', 'layout.js', 'drawing.js'].map(name=>name+self.location.search));
self.onmessage = ({data:{graph,width,height}}) => {
  const geo=Drawing.geometry(graph,width,height);
  self.postMessage({geo});
  const {max}=Engine.solve(graph);
  self.postMessage({max});
};
