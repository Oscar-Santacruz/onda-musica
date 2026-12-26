// Browser image lazy-loading can start several screens ahead, competing
// with the first MP3. Only queue visible rows and the next few covers.
export function nearbyCovers(root){
  const images=root.querySelectorAll('img[data-cover]')
  const reveal=img=>{
    img.src=img.dataset.cover
    delete img.dataset.cover
  }
  if(!images.length)return
  if(typeof IntersectionObserver!=='function'){
    images.forEach(reveal)
    return
  }
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      if(!entry.isIntersecting)continue
      observer.unobserve(entry.target)
      reveal(entry.target)
    }
  },{rootMargin:'140px 0px'})
  images.forEach(img=>observer.observe(img))
  return ()=>observer.disconnect()
}
