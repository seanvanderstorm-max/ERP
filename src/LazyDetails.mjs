import React,{useState} from 'react';

// A content factory avoids constructing retained evidence until it is opened.
export default function LazyDetails({summary,children,...props}){
  const [open,setOpen]=useState(false);
  return React.createElement('details',{
    ...props,
    onToggle:event=>{
      if(event.target===event.currentTarget)setOpen(event.currentTarget.open);
    },
  },React.createElement('summary',null,summary),open?children():null);
}
