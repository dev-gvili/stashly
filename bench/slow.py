# Slows a browser (a pid and all its children) to SHARE of its speed with short stops.
import os,sys,time,signal
root=int(sys.argv[1]);share=float(sys.argv[2]);P=.02
def tree():
  out=[root]
  for x in out:
    try:
      for t in os.listdir(f'/proc/{x}/task'): out+=[int(c) for c in open(f'/proc/{x}/task/{t}/children').read().split()]
    except OSError: pass
  return out
def go(ids,s):
  for i in ids:
    try: os.kill(i,s)
    except OSError: pass
ids=tree();n=0
signal.signal(signal.SIGTERM,lambda *_:(go(tree(),signal.SIGCONT),os._exit(0)))
while os.path.exists(f'/proc/{root}'):
  if n%50==0: ids=tree()
  n+=1;go(ids,signal.SIGSTOP);time.sleep(P*(1-share));go(ids,signal.SIGCONT);time.sleep(P*share)
